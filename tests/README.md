# Test Layout

- `tests/event-gate.spec.ts` covers pure policy decisions, safe projections, and
  each trusted Stent handler with a small structural host fixture.
- `tests/plugin.spec.ts` covers Loader exports, the hard Stent dependency, patch
  registration, and fiber disposal.

A future Stent binding suite should use a fresh child process per target package,
so transformed module caches cannot leak between target/version scenarios.
