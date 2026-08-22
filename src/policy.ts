/** Pure rule matching and policy evaluation. */

import type { ResolvedConfig, RequiredRule } from './config.ts'
import type {
  EventDecision,
  EventPolicy,
  EventPolicyContext,
  SessionEventLike,
} from './types.ts'

/**
 * Event types whose payload is part of replay/projection structure and therefore
 * cannot be redacted by a generic persistence consumer hook.
 */
export const PERSISTENCE_CRITICAL_TYPES = [
  'user/message',
  'assistant/message',
  'assistant/chunk',
  'tool/call',
  'tool/result',
  'turn/start',
  'turn/end',
  'step/start',
  'step/end',
  'request/header',
  'request/context',
  'todo/write',
] as const

/** Return true for exact strings and prefix patterns ending in `*`. */
export function matchesPattern(pattern: string, value: string): boolean {
  return pattern.endsWith('*')
    ? value.startsWith(pattern.slice(0, -1))
    : pattern === value
}

/**
 * Validate rules that would make the canonical replay contract unsafe. A
 * generic enqueue hook can redact a payload while retaining its seq, but it
 * must not redact event types known to drive core replay/projection state.
 */
export function validateRules(rules: readonly RequiredRule[]): void {
  for (const [index, rule] of rules.entries()) {
    for (const protectedType of PERSISTENCE_CRITICAL_TYPES) {
      if (rule.persist === 'redacted' && matchesPattern(rule.type, protectedType)) {
        throw new Error(
          `session-event-gate: rule ${index} would redact replay-critical event "${protectedType}"; keep it persisted in full`,
        )
      }
    }
  }
}

/** Build the policy used by all live, history, and persistence handlers. */
export function createEventPolicy(config: ResolvedConfig): EventPolicy {
  validateRules(config.rules)
  const rules = [...config.rules].sort(compareSpecificity)

  return {
    decide(event: SessionEventLike, context: EventPolicyContext = {}): EventDecision {
      const rule = rules.find(candidate => matchesRule(candidate, event, context))
      return {
        present: rule?.present ?? 'full',
        persist: rule?.persist ?? 'full',
        rule,
      }
    },
  }
}

function matchesRule(rule: RequiredRule, event: SessionEventLike, context: EventPolicyContext): boolean {
  if (!matchesPattern(rule.type, event.type)) return false
  if (rule.sessionId !== undefined) {
    return context.sessionId !== undefined && matchesPattern(rule.sessionId, context.sessionId)
  }
  return true
}

/** More specific rules win; stable sort preserves declaration order for ties. */
function compareSpecificity(left: RequiredRule, right: RequiredRule): number {
  const sessionScore = Number(right.sessionId !== undefined) - Number(left.sessionId !== undefined)
  if (sessionScore !== 0) return sessionScore
  const typeScore = Number(!right.type.endsWith('*')) - Number(!left.type.endsWith('*'))
  return typeScore
}
