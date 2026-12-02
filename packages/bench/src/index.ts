/**
 * Benchmark harness (owner: builder C).
 * Loads benchmark cases, runs agents and axe-core over them, matches findings to seeded
 * barriers, computes recall / precision / FP rate, and writes results.json + RESULTS.md.
 */
export * from './axe.ts';
export * from './core-agent.ts';
export * from './fake.ts';
export * from './harness.ts';
export * from './leaderboard.ts';
export * from './manifest.ts';
export * from './match.ts';
export * from './metrics.ts';
export * from './stats.ts';
export * from './task.ts';
export * from './walker.ts';
export {
  createPlaywrightAxeScanner,
  launchChromium,
  loadPlaywright,
  type PlaywrightAxeScanner,
} from './axe-playwright.ts';
export * from './run-fixtures.ts';
