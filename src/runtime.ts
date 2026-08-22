/** Cordis activation and Stent registration for session-event-gate. */

import type { Context } from '@deepseek-ai/cordis'
import type { StentService } from '@oh-my-dsh/stent'
import { resolveConfig, type Config } from './config.ts'
import { registerPatches, SessionEventGateRuntime } from './stent-handlers.ts'

/** Context contract after Cordis has satisfied the hard Stent dependency. */
export type SessionEventGateContext = Context & { stent: StentService }

/** Runtime objects exposed for focused integration tests and diagnostics. */
export interface PluginRuntime {
  readonly gate: SessionEventGateRuntime
}

/**
 * Apply the plugin. The profile must carry `config.stent.patches`; without the
 * bootstrap metadata the plugin fails closed instead of registering inert hooks.
 */
export function apply(ctx: SessionEventGateContext, config: Config = {}): PluginRuntime {
  const resolved = resolveConfig(config)
  if (resolved.stent === undefined) {
    throw new Error(
      'session-event-gate: requires config.stent.patches and the Stent launcher; refusing to run without load-time hooks',
    )
  }

  const gate = new SessionEventGateRuntime(resolved)
  registerPatches(ctx.stent, gate)
  return { gate }
}
