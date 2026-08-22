/** Safe event projections for transport and persistence boundaries. */

import type { JsonRecord, SessionEventLike } from './types.ts'

/**
 * Replace an event with a seq-preserving wire placeholder. The original type
 * and data are intentionally omitted so policy metadata cannot leak payload.
 */
export function hiddenEvent(event: SessionEventLike, type: string): SessionEventLike {
  const result: JsonRecord = {
    type,
    seq: event.seq,
    data: {},
    ignorable: true,
  }
  if (event.time !== undefined) result.time = event.time
  return result as SessionEventLike
}

/**
 * Replace an event with a durable seq-preserving tombstone. This keeps the
 * append-only persistence cursor contiguous without retaining the source data.
 */
export function redactedEvent(event: SessionEventLike, type: string): SessionEventLike {
  const result: JsonRecord = {
    type,
    seq: event.seq,
    data: {},
    ignorable: true,
  }
  if (event.time !== undefined) result.time = event.time
  return result as SessionEventLike
}

/** Check the minimum shape required before a value is treated as an event. */
export function isSessionEvent(value: unknown): value is SessionEventLike {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false
  const event = value as { type?: unknown; seq?: unknown }
  return typeof event.type === 'string'
    && event.type.length > 0
    && typeof event.seq === 'number'
    && Number.isInteger(event.seq)
    && event.seq >= 0
}

/** Narrow an arbitrary object-like value without importing host wire types. */
export function asRecord(value: unknown): JsonRecord | undefined {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? value as JsonRecord
    : undefined
}
