/** Public event and policy contracts used by the session-event-gate plugin. */

/** Whether an event is sent as its original payload or a seq-preserving placeholder. */
export type PresentMode = 'full' | 'hidden'

/** Whether the original event payload is retained by the persistence queue. */
export type PersistMode = 'full' | 'redacted'

/** DSH consumer boundary at which a policy decision is being applied. */
export type GateChannel = 'append' | 'live' | 'history' | 'persistence'

/** Narrow structural event contract; avoids importing DSH source-only types. */
export interface SessionEventLike {
  readonly type: string
  readonly seq: number
  readonly time?: number
  readonly data?: unknown
  readonly ignorable?: true
  readonly [key: string]: unknown
}

/** One ordered policy rule. A trailing `*` performs a prefix match. */
export interface EventRule {
  readonly type: string
  readonly sessionId?: string
  readonly present?: PresentMode
  readonly persist?: PersistMode
}

/** Context available to the pure policy evaluator. */
export interface EventPolicyContext {
  readonly sessionId?: string
  readonly channel?: GateChannel
}

/** Resolved policy result for one event. */
export interface EventDecision {
  readonly present: PresentMode
  readonly persist: PersistMode
  readonly rule: EventRule | undefined
}

/** Pure policy evaluator contract. */
export interface EventPolicy {
  decide(event: SessionEventLike, context?: EventPolicyContext): EventDecision
}

/** A value that can cross the host frame/persistence seam. */
export type JsonRecord = Record<string, unknown>
