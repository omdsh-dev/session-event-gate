import Loader from '@deepseek-ai/cordis-plugin-loader'
import { Context } from '@deepseek-ai/cordis'
import { describe, expect, it } from 'vitest'
import { StentService } from '@oh-my-dsh/stent'
import * as plugin from '../src/index.ts'
import {
  FRAME_QUEUE_PUSH_PATCH_ID,
  HISTORY_PAGE_PATCH_ID,
  PERSISTENCE_ENQUEUE_PATCH_ID,
  SESSION_APPEND_PATCH_ID,
  patchStubs,
} from '../src/index.ts'

describe('session-event-gate function plugin', () => {
  it('keeps the named Loader namespace and hard Stent dependency', () => {
    expect('default' in plugin).toBe(false)
    const loader = Object.create(Loader.prototype) as Loader
    const unwrapped = loader.unwrapExports(plugin) as Record<string, unknown>
    expect(unwrapped).toBe(plugin)
    expect(unwrapped.name).toBe('session-event-gate')
    expect(unwrapped.inject).toEqual(['stent'])
    expect(unwrapped.Config).toBeDefined()
    expect(typeof unwrapped.apply).toBe('function')
  })

  it('publishes required descriptors for every DSH boundary', () => {
    expect(patchStubs()).toEqual([
      expect.objectContaining({
        id: SESSION_APPEND_PATCH_ID,
        required: true,
        operation: 'around',
        target: expect.objectContaining({
          module: '@deepseek-ai/dsh-session',
          versionRange: '>=0.1.1-rc.1 <0.2.0',
          filePaths: ['src/index.ts', 'lib/index.js'],
          functionQuery: { methodName: 'append', kind: 'Sync' },
        }),
      }),
      expect.objectContaining({
        id: FRAME_QUEUE_PUSH_PATCH_ID,
        required: true,
        operation: 'around',
      }),
      expect.objectContaining({
        id: HISTORY_PAGE_PATCH_ID,
        required: true,
        operation: 'after',
      }),
      expect.objectContaining({
        id: PERSISTENCE_ENQUEUE_PATCH_ID,
        required: true,
        operation: 'before',
      }),
    ])
  })

  it('fails closed when the profile omitted Stent patch metadata', async () => {
    const ctx = new Context()
    await ctx.plugin(StentService)
    await expect(ctx.plugin(plugin)).rejects.toThrow(/config\.stent\.patches/)
    await ctx.fiber.dispose()
  })

  it('registers all hooks and disposes them with the plugin fiber', async () => {
    const ctx = new Context()
    await ctx.plugin(StentService)
    const fiber = await ctx.plugin(plugin, { stent: { patches: patchStubs() } })
    const ids = ctx.stent.list().map(info => info.id)
    expect(ids).toEqual([
      FRAME_QUEUE_PUSH_PATCH_ID,
      HISTORY_PAGE_PATCH_ID,
      PERSISTENCE_ENQUEUE_PATCH_ID,
      SESSION_APPEND_PATCH_ID,
    ].sort())

    await fiber.dispose()
    expect(ctx.stent.list().filter(info => info.id.startsWith('session-event-gate/'))).toEqual([])
    await ctx.fiber.dispose()
  })
})
