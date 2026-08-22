/** Serializable configuration and defaults for session-event-gate. */

import z from '@deepseek-ai/schemastery'
import type { EventRule, PersistMode, PresentMode } from './types.ts'

const DEFAULT_HIDDEN_EVENT_TYPE = 'session-event-gate/hidden'
const DEFAULT_REDACTED_EVENT_TYPE = 'session-event-gate/redacted'

/** Configuration supplied by a Cordis profile row. */
export interface Config {
  /** Rules are evaluated by specificity, then by declaration order. */
  readonly rules?: readonly EventRule[]
  /** Wire event type used for hidden frontend placeholders. */
  readonly hiddenEventType?: string
  /** Durable tombstone type used when the original payload is redacted. */
  readonly redactedEventType?: string
  /** Stent profile metadata; handlers are always code-owned. */
  readonly stent?: unknown
}

/** Configuration after direct-call defaults have been resolved. */
export interface ResolvedConfig {
  readonly rules: readonly RequiredRule[]
  readonly hiddenEventType: string
  readonly redactedEventType: string
  readonly stent?: unknown
}

/** A rule with explicit modes, used internally by the evaluator. */
export interface RequiredRule {
  readonly type: string
  readonly sessionId?: string
  readonly present: PresentMode
  readonly persist: PersistMode
}

const presentSchema = z.union([z.const('full'), z.const('hidden')])
const persistSchema = z.union([z.const('full'), z.const('redacted')])

/** Loader-visible configuration schema. */
export const Config = z.object({
  rules: z.array(z.object({
    type: z.string(),
    sessionId: z.string(),
    present: presentSchema.default('full'),
    persist: persistSchema.default('full'),
  })).default([]),
  hiddenEventType: z.string().default(DEFAULT_HIDDEN_EVENT_TYPE),
  redactedEventType: z.string().default(DEFAULT_REDACTED_EVENT_TYPE),
  stent: z.any(),
}) as unknown as z<Config>

/** Resolve defaults for direct callers that bypass Cordis Loader. */
export function resolveConfig(config: Config = {}): ResolvedConfig {
  const rules = (config.rules ?? []).map((rule, index): RequiredRule => {
    if (rule.type.trim() === '') {
      throw new Error(`session-event-gate: rule ${index} has an empty type matcher`)
    }
    const resolved: RequiredRule = {
      type: rule.type,
      present: rule.present ?? 'full',
      persist: rule.persist ?? 'full',
      ...(rule.sessionId === undefined ? {} : { sessionId: rule.sessionId }),
    }
    return resolved
  })

  const hiddenEventType = config.hiddenEventType ?? DEFAULT_HIDDEN_EVENT_TYPE
  const redactedEventType = config.redactedEventType ?? DEFAULT_REDACTED_EVENT_TYPE
  if (hiddenEventType.trim() === '' || redactedEventType.trim() === '') {
    throw new Error('session-event-gate: placeholder event types must not be empty')
  }

  return {
    rules,
    hiddenEventType,
    redactedEventType,
    ...(config.stent === undefined ? {} : { stent: config.stent }),
  }
}

export { DEFAULT_HIDDEN_EVENT_TYPE, DEFAULT_REDACTED_EVENT_TYPE }
