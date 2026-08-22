/** Stent descriptors and trusted handlers for DSH event boundaries. */

import type {
  StentAfterHandler,
  StentAroundHandler,
  StentCall,
  StentPatchStub,
  StentService,
} from '@oh-my-dsh/stent'
import { createEventPolicy } from './policy.ts'
import type { ResolvedConfig } from './config.ts'
import type { EventPolicy, EventPolicyContext, JsonRecord, SessionEventLike } from './types.ts'
import { asRecord, hiddenEvent, isSessionEvent, redactedEvent } from './wire.ts'

/** Stable patch ids shared by static profile metadata and runtime handlers. */
export const SESSION_APPEND_PATCH_ID = 'session-event-gate/session-append'
export const FRAME_QUEUE_PUSH_PATCH_ID = 'session-event-gate/frame-queue-push'
export const HISTORY_PAGE_PATCH_ID = 'session-event-gate/history-page'
export const PERSISTENCE_ENQUEUE_PATCH_ID = 'session-event-gate/persistence-enqueue'

/** DSH release range this first implementation was inspected against. */
export const DSH_VERSION_RANGE = '>=0.1.1-rc.1 <0.2.0'

const SESSION_APPEND_TARGET = {
  module: '@deepseek-ai/dsh-session',
  versionRange: DSH_VERSION_RANGE,
  filePaths: ['src/index.ts', 'lib/index.js'],
  functionQuery: { methodName: 'append', kind: 'Sync' as const },
}

const API_PROXY_TARGET = {
  module: '@deepseek-ai/dsh-host-apiproxy',
  versionRange: DSH_VERSION_RANGE,
  filePaths: ['src/api-proxy.ts', 'lib/index.js'],
}

const FRAME_QUEUE_PUSH_TARGET = {
  ...API_PROXY_TARGET,
  functionQuery: { methodName: 'push', kind: 'Sync' as const },
}

const HISTORY_PAGE_TARGET = {
  ...API_PROXY_TARGET,
  functionQuery: { functionName: 'historyPage', kind: 'Sync' as const },
}

const PERSISTENCE_ENQUEUE_TARGET = {
  module: '@deepseek-ai/dsh-session-persistence',
  versionRange: DSH_VERSION_RANGE,
  filePaths: ['src/write-behind.ts', 'lib/index.js'],
  functionQuery: { methodName: 'enqueue', kind: 'Sync' as const },
}

/** Static descriptors carried in `config.stent.patches`; handlers stay in code. */
export function patchStubs(): StentPatchStub[] {
  return [
    {
      id: SESSION_APPEND_PATCH_ID,
      required: true,
      priority: 100,
      target: SESSION_APPEND_TARGET,
      operation: 'around',
    },
    {
      id: FRAME_QUEUE_PUSH_PATCH_ID,
      required: true,
      priority: 100,
      target: FRAME_QUEUE_PUSH_TARGET,
      operation: 'around',
    },
    {
      id: HISTORY_PAGE_PATCH_ID,
      required: true,
      priority: 100,
      target: HISTORY_PAGE_TARGET,
      operation: 'after',
    },
    {
      id: PERSISTENCE_ENQUEUE_PATCH_ID,
      required: true,
      priority: 100,
      target: PERSISTENCE_ENQUEUE_TARGET,
      operation: 'before',
    },
  ]
}

/** Runtime state shared by all consumer-boundary handlers. */
export class SessionEventGateRuntime {
  readonly policy: EventPolicy
  private readonly sessionIds = new WeakMap<object, string>()
  private readonly activeSessionIds: string[] = []

  constructor(readonly config: ResolvedConfig) {
    this.policy = createEventPolicy(config)
  }

  /** Associate a live event object with its owning session when available. */
  remember(event: SessionEventLike, sessionId: string): void {
    this.sessionIds.set(event, sessionId)
  }

  /** Read the association, which also works before persistence-owned cloning. */
  sessionIdFor(event: SessionEventLike): string | undefined {
    return this.sessionIds.get(event)
  }

  /** Mark the synchronous Session.append call whose observers are running. */
  enterSession(sessionId: string): void {
    this.activeSessionIds.push(sessionId)
  }

  /** Close the append scope even when the original function throws. */
  leaveSession(sessionId: string): void {
    const index = this.activeSessionIds.lastIndexOf(sessionId)
    if (index >= 0) this.activeSessionIds.splice(index, 1)
  }

  /** Resolve a session id while a synchronous append observer is executing. */
  activeSessionId(): string | undefined {
    return this.activeSessionIds[this.activeSessionIds.length - 1]
  }

  decide(event: SessionEventLike, channel: EventPolicyContext['channel'], sessionId?: string) {
    return this.policy.decide(event, {
      ...(channel === undefined ? {} : { channel }),
      ...(sessionId === undefined ? {} : { sessionId }),
    })
  }

  toHidden(event: SessionEventLike): SessionEventLike {
    return hiddenEvent(event, this.config.hiddenEventType)
  }

  toRedacted(event: SessionEventLike): SessionEventLike {
    return redactedEvent(event, this.config.redactedEventType)
  }
}

/** Scope synchronous Session.append observers and remember its result. */
export function createSessionAppendHandler(gate: SessionEventGateRuntime): StentAroundHandler {
  return (call: StentCall, invoke: () => unknown): unknown => {
    const self = asRecord(call.self)
    const sessionId = self?.id
    if (typeof sessionId !== 'string') return invoke()

    gate.enterSession(sessionId)
    try {
      const result = invoke()
      if (isSessionEvent(result)) gate.remember(result, sessionId)
      return result
    } finally {
      gate.leaveSession(sessionId)
    }
  }
}

/** Replace hidden session/event payloads before they enter a FrameQueue. */
export function createFrameQueueHandler(gate: SessionEventGateRuntime): StentAroundHandler {
  return (call: StentCall, invoke: () => unknown): unknown => {
    const item = asRecord(call.arguments[0])
    const payload = asRecord(item?.payload)
    if (item === undefined || payload === undefined || payload.type !== 'session/event') return invoke()

    const event = payload.event
    if (!isSessionEvent(event)) return invoke()
    const sessionId = typeof payload.sessionId === 'string' ? payload.sessionId : gate.sessionIdFor(event)
    const decision = gate.decide(event, 'live', sessionId)
    if (decision.present === 'full') return invoke()

    call.arguments[0] = {
      ...item,
      payload: {
        ...payload,
        event: gate.toHidden(event),
      },
    }
    const rewrittenPayload = (call.arguments[0] as JsonRecord).payload as JsonRecord
    delete rewrittenPayload.view
    return invoke()
  }
}

/** Rewrite history entries one-for-one, preserving page boundaries and views. */
export function createHistoryPageHandler(gate: SessionEventGateRuntime): StentAfterHandler {
  return (call: StentCall): undefined => {
    const page = asRecord(call.result)
    const entries = page?.events
    if (page === undefined || !Array.isArray(entries)) return undefined

    const rewritten = entries.map(entry => rewriteHistoryEntry(entry, gate))
    call.result = { ...page, events: rewritten }
    return undefined
  }
}

function rewriteHistoryEntry(entry: unknown, gate: SessionEventGateRuntime): unknown {
  const record = asRecord(entry)
  if (record === undefined) return entry
  const event = isSessionEvent(record.event)
    ? record.event
    : isSessionEvent(entry)
      ? entry
      : undefined
  if (event === undefined) return entry

  const decision = gate.decide(event, 'history', gate.sessionIdFor(event))
  if (decision.present === 'full') return entry
  if (isSessionEvent(entry)) return gate.toHidden(event)
  const rewritten: JsonRecord = { ...record, event: gate.toHidden(event) }
  delete rewritten.view
  return rewritten
}

/** Replace the queued persistence argument before WriteBehind clones it. */
export function createPersistenceEnqueueHandler(gate: SessionEventGateRuntime): (call: StentCall) => void {
  return (call: StentCall): void => {
    const event = call.arguments[0]
    if (!isSessionEvent(event)) return
    const sessionId = gate.sessionIdFor(event) ?? gate.activeSessionId()
    const decision = gate.decide(event, 'persistence', sessionId)
    if (decision.persist === 'redacted') call.arguments[0] = gate.toRedacted(event)
  }
}

/** Register all trusted handlers on the caller's Stent-owned plugin fiber. */
export function registerPatches(stent: StentService, gate: SessionEventGateRuntime): void {
  const handlers = new Map<string, NonNullable<Parameters<StentService['register']>[0]>['handler']>([
    [SESSION_APPEND_PATCH_ID, createSessionAppendHandler(gate)],
    [FRAME_QUEUE_PUSH_PATCH_ID, createFrameQueueHandler(gate)],
    [HISTORY_PAGE_PATCH_ID, createHistoryPageHandler(gate)],
    [PERSISTENCE_ENQUEUE_PATCH_ID, createPersistenceEnqueueHandler(gate)],
  ])

  for (const stub of patchStubs()) {
    const handler = handlers.get(stub.id)
    if (handler === undefined) throw new Error(`session-event-gate: missing runtime handler for ${stub.id}`)
    stent.register({ ...stub, handler })
  }
}

/** Return a plain snapshot useful to diagnostics and tests. */
export function patchIds(): readonly string[] {
  return patchStubs().map(patch => patch.id)
}

/** Type guard for the small frame shape used by the host API proxy. */
export function isSessionEventFrame(value: unknown): value is { payload: JsonRecord } {
  const record = asRecord(value)
  return record !== undefined && asRecord(record.payload) !== undefined
}
