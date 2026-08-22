/** Loader-facing function-plugin namespace for session-event-gate. */

export const name = 'session-event-gate'

/** Stent is a hard dependency: no inert plugin without the hook service. */
export const inject = ['stent'] as const

export { Config, resolveConfig } from './config.ts'
export type { Config as SessionEventGateConfig, ResolvedConfig, RequiredRule } from './config.ts'
export { apply } from './runtime.ts'
export type { PluginRuntime, SessionEventGateContext } from './runtime.ts'
export {
  DSH_VERSION_RANGE,
  FRAME_QUEUE_PUSH_PATCH_ID,
  HISTORY_PAGE_PATCH_ID,
  PERSISTENCE_ENQUEUE_PATCH_ID,
  SESSION_APPEND_PATCH_ID,
  patchIds,
  patchStubs,
  registerPatches,
  SessionEventGateRuntime,
} from './stent-handlers.ts'
export { createEventPolicy, matchesPattern, PERSISTENCE_CRITICAL_TYPES, validateRules } from './policy.ts'
export { hiddenEvent, isSessionEvent, redactedEvent } from './wire.ts'
export type {
  EventDecision,
  EventPolicy,
  EventPolicyContext,
  EventRule,
  GateChannel,
  JsonRecord,
  PersistMode,
  PresentMode,
  SessionEventLike,
} from './types.ts'
