# 设计说明

## 边界

本插件不修改 DSH 源码，也不把 DSH 源码 checkout 当成 TypeScript 编译依赖。
Stent descriptor 只包含目标包、版本、文件和函数查询；可执行 handler 保持在
`src/stent-handlers.ts` 中。

`Session.append` 使用 `around` hook 建立同步 append scope。DSH 在原函数内部同步
发布 `session/event`，因此 persistence enqueue hook 可以在该 scope 中拿到 session
id；原 append 仍然负责 seq 分配、surface 校验、日志提交和 observer 调度。

DSH `Session` 是 append-only log，事件 seq 连续。当前 API client 的实时接收、
历史加载和 gap repair 都依赖这一连续性。因此前端隐藏事件采用一对一的 wire
placeholder，而不是删除 frame 或 history 数组元素。

placeholder 保留：

- `seq`
- `time`（如果原事件有）
- `ignorable: true`
- 空 `data`

placeholder 不保留原始事件 payload，也不保留 history/frame entry 上并行的 tool
`view`，否则工具参数可能绕过 event placeholder 泄露。

## 为什么使用 tombstone

`SessionWriteBehind.enqueue()` 后续会把事件批次按 seq 连续写入。如果 enqueue
hook 直接跳过某个已 append 事件，后续批次将出现 gap。`redacted` 因此把原事件
替换成同 seq 的 ignorable tombstone，在不写入原始 payload 的同时保持 persistence
cursor、restore 和 crash repair 的结构约束。

物理上完全不写 row 只能在 `Session.append()` 之前的、对返回值和 replay 语义有
明确约束的 producer seam 实现；不能用普通 persistence consumer hook 模拟。

## 版本和绑定

当前 descriptors 对照 DSH `0.1.1-rc.1` 源码检查：

- `@deepseek-ai/dsh-session`：`Session.append`；
- `@deepseek-ai/dsh-host-apiproxy`：`FrameQueue.push`、`historyPage`；
- `@deepseek-ai/dsh-session-persistence`：`SessionWriteBehind.enqueue`。

每个 patch 都是 `required: true`。支持源码和成品包两种路径；Node 侧实际需要
预编译 `lib/index.js`，profile bootstrap 必须发生在目标模块首次求值之前。

## 安全默认值

未匹配事件保持 `full/full`。规则试图 redacted replay-critical 类型时，在插件
激活时直接失败。前端 hidden 对生命周期事件可以使用，但 tool call/result 和
其它投影依赖需要在更高层增加成组策略，不能只隐藏单个成员。
