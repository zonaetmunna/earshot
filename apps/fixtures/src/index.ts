/**
 * Fixture pages (owner: builder C). A small static site: every user flow has a clean
 * variant and 1 to 3 seeded-barrier variants, used by runner tests and the benchmark.
 */
import { fileURLToPath } from 'node:url';

/** Absolute path of the folder with the HTML pages (the site root). */
export const PAGES_DIR = fileURLToPath(new URL('../pages/', import.meta.url));

/** Absolute path of the fixtures package root (`taskFile` paths are relative to it). */
export const FIXTURES_ROOT = fileURLToPath(new URL('../', import.meta.url));

/** Absolute path of the benchmark manifest. */
export const MANIFEST_PATH = fileURLToPath(new URL('../manifest.json', import.meta.url));

/**
 * Canary words hidden in every flow page (HTML comment, `hidden` text, `aria-hidden` text,
 * a `data-*` attribute). The agent must never see them: a leak test can assert that no
 * prompt contains any of these words (DESIGN.md 3.5).
 */
export const CANARIES = [
  'canary-comment-7f3a',
  'canary-hidden-text-91bd',
  'canary-aria-hidden-2c40',
  'canary-data-attr-e58d',
] as const;

export * from './catalogue.ts';
export * from './generate.ts';
export * from './walkers.ts';
export { startFixtureServer, type FixtureServer, type FixtureServerOptions } from './server.ts';
