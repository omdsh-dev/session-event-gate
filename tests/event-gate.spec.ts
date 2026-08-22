import { describe, expect, it } from 'vitest'
import { resolveConfig } from '../src/config.ts'
import { createEventPolicy } from '../src/policy.ts'
import {
  createFrameQueueHandler,
  createHistoryPageHandler,
  createPersistenceEnqueueHandler,
  createSessionAppendHandler,
  SessionEventGateRuntime,
} from '../src/stent-handlers.ts'
import { hiddenEvent, redactedEvent } from '../src/wire.ts'
import type { SessionEventLike } from '../src/types.ts'

function event(type: string, seq = 4): SessionEventLike {
  return { type, seq, time: 1700000000000 + seq, data: { secret: true } }
}

function gate(config: Parameters<typeof resolveConfig>[0] = {}): SessionEventGateRuntime {
  return new SessionEventGateRuntime(resolveConfig({ stent: {}, ...config }))
}

describe('event policy', () => {
  it('defaults unlisted events to full/full', () => {
    const policy = createEventPolicy(resolveConfig())
    expect(policy.decide(event('ordinary/event'))).toMatchObject({ present: 'full', persist: 'full' })
  })

  it('prefers exact and session-specific rules over broad rules', () => {
    const policy = createEventPolicy(resolveConfig({
      rules: [
        { type: 'debug/*', present: 'hidden', persist: 'redacted' },
        { type: 'debug/detail', present: 'full', persist: 'redacted' },
        { type: 'debug/detail', sessionId: 'session-1', present: 'hidden', persist: 'full' },
      ],
    }))

    expect(policy.decide(event('debug/detail'), { sessionId: 'session-1' })).toMatchObject({
      present: 'hidden',
      persist: 'full',
    })
    expect(policy.decide(event('debug/detail'), { sessionId: 'session-2' })).toMatchObject({
      present: 'full',
      persist: 'redacted',
    })
    expect(policy.decide(event('debug/other'))).toMatchObject({
      present: 'hidden',
      persist: 'redacted',
    })
  })

  it('rejects redaction rules that could damage core replay state', () => {
    expect(() => createEventPolicy(resolveConfig({
      rules: [{ type: 'tool/*', persist: 'redacted' }],
    }))).toThrow(/tool\/call/)
  })
})

describe('safe projections', () => {
  it('preserve sequence metadata without copying payload', () => {
    expect(hiddenEvent(event('debug/log'), 'session-event-gate/hidden')).toEqual({
      type: 'session-event-gate/hidden',
      seq: 4,
      time: 1700000000004,
      data: {},
      ignorable: true,
    })
    expect(redactedEvent(event('debug/log'), 'session-event-gate/redacted')).toEqual({
      type: 'session-event-gate/redacted',
      seq: 4,
      time: 1700000000004,
      data: {},
      ignorable: true,
    })
  })
})

describe('Stent handlers', () => {
  it('rewrites a hidden live session/event frame and preserves the queue call', () => {
    const runtime = gate({ rules: [{ type: 'debug/*', present: 'hidden' }] })
    const item = {
      payload: {
        type: 'session/event',
        sessionId: 'session-1',
        event: event('debug/log'),
        view: { name: 'debug', args: { secret: true } },
      },
    }
    const call = { arguments: [item], self: undefined }
    const invoke = () => 'queued'

    const result = createFrameQueueHandler(runtime)(call, invoke)

    expect(result).toBe('queued')
    expect(call.arguments[0]).toMatchObject({
      payload: {
        type: 'session/event',
        sessionId: 'session-1',
        event: { type: 'session-event-gate/hidden', seq: 4, data: {}, ignorable: true },
      },
    })
    expect((call.arguments[0] as { payload: { view?: unknown } }).payload.view).toBeUndefined()
    expect((call.arguments[0] as { payload: { event: SessionEventLike } }).payload.event.data).not.toMatchObject({ secret: true })
  })

  it('rewrites history entries one-for-one and strips views with hidden payloads', () => {
    const runtime = gate({ rules: [{ type: 'trace/*', present: 'hidden' }] })
    const view = { name: 'tool', args: { safe: true } }
    const call = {
      arguments: [],
      self: undefined,
      result: {
        events: [
          { event: event('trace/log'), view },
          { event: event('ordinary/event', 5) },
        ],
        hasMore: true,
      },
    }

    createHistoryPageHandler(runtime)(call)

    expect(call.result.events).toHaveLength(2)
    expect(call.result.events[0]).toEqual({
      event: { type: 'session-event-gate/hidden', seq: 4, time: 1700000000004, data: {}, ignorable: true },
    })
    expect(call.result.events[1]?.event).toMatchObject({ type: 'ordinary/event', seq: 5 })
    expect(call.result.hasMore).toBe(true)
  })

  it('redacts before the persistence queue can clone the original', () => {
    const runtime = gate({ rules: [{ type: 'debug/*', persist: 'redacted' }] })
    const call = { arguments: [event('debug/log')], self: undefined }

    createPersistenceEnqueueHandler(runtime)(call)

    expect(call.arguments[0]).toEqual({
      type: 'session-event-gate/redacted',
      seq: 4,
      time: 1700000000004,
      data: {},
      ignorable: true,
    })
  })

  it('passes the active append session id to persistence policy evaluation', () => {
    const runtime = gate({ rules: [{ type: 'debug/*', sessionId: 'session-1', persist: 'redacted' }] })
    const appended = event('debug/log')
    const persistence = createPersistenceEnqueueHandler(runtime)
    let queued: unknown

    createSessionAppendHandler(runtime)({
      arguments: [],
      self: { id: 'session-1' },
    }, () => {
      const call = { arguments: [appended], self: undefined }
      persistence(call)
      queued = call.arguments[0]
      return appended
    })

    expect(queued).toMatchObject({ type: 'session-event-gate/redacted', seq: 4 })
    expect(runtime.sessionIdFor(appended)).toBe('session-1')
  })
})
