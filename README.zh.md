# session-event-gate

这是一个独立的 DSH Cordis 插件，使用 `@oh-my-dsh/stent` hook 在不修改 DSH
源码的情况下，控制会话事件的前端呈现和持久化内容。

## 第一阶段语义

```text
present: full    原始事件发送到前端
present: hidden  发送保留 seq/time 的隐藏占位事件

persist: full    持久化原始事件
persist: redacted 持久化同 seq 的空 payload tombstone
```

默认未匹配的事件仍然是 `full/full`。

`hidden` 不会从事件窗口中删除元素，而是用
`session-event-gate/hidden` 替换，避免当前客户端的 seq gap repair 和历史
分页连续性检查被触发。实时流、history、重连和 subagent history 都经过同
一套规则；隐藏事件的 `view` 也会一并移除，避免工具参数等旁路数据泄露。

`redacted` 不会把原始 payload 传给 `SessionWriteBehind` 的 clone/写入路径，
但会保留同 seq 的 `session-event-gate/redacted` tombstone。直接在持久化队列
中丢弃已经 append 的事件会造成 seq gap，因此第一阶段不提供这种不安全的
删除方式。

通用 hook 也不会把 `user/message`、`assistant/message`、tool 配对、turn/step
边界、request header/context 或 todo projection 事件改成 redacted；这些事件
是 replay、projection、恢复或工具展示的结构依赖。

## 配置

```yaml
rules:
  - type: 'debug/*'
    present: hidden
    persist: redacted
  - type: 'trace/*'
    present: hidden
    persist: redacted
  - type: 'assistant/chunk'
    present: hidden
    persist: full
```

规则支持精确匹配和以 `*` 结尾的前缀匹配。精确类型优先于通配类型；带
`sessionId` 的规则优先于不带 session 条件的规则。

## Stent hook

`src/stent-handlers.ts` 声明四个稳定 patch：

- `Session.append` 的 `around`：限定同步 publication 作用域，并建立 event 到
  session id 的关联，不改变 canonical append；
- `FrameQueue.push` 的 `around`：改写实时 `session/event` frame；
- `historyPage` 的 `after`：一对一改写 history entry，保留分页边界和 view；
- `SessionWriteBehind.enqueue` 的 `before`：在 persistence clone 前替换
  redacted tombstone。

插件通过 Cordis `inject = ['stent']` 声明 Stent 是硬依赖。没有 Stent 或没有
profile 提供 `config.stent.patches` 时，插件会 fail closed，不注册一个看似
启用但实际上没有效果的 hook。

静态 patch descriptor 位于 `cordis.patch.yml`；trusted handler 只在 TypeScript
代码中注册，不从 YAML 或模型输入反序列化。

## 开发验证

```sh
pnpm install
pnpm run typecheck
pnpm test
pnpm run build
```

当前包保持 `private: true`，先完成真实 profile、Stent binding 和前端/恢复集成
验证后再考虑发布。
