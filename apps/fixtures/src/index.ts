/**
 * Fixture pages (owner: builder C). Small static HTML pages, clean and with seeded
 * barriers, used by runner integration tests and the benchmark.
 */
import { fileURLToPath } from 'node:url';

/** Absolute path of the folder with the HTML pages. */
export const PAGES_DIR = fileURLToPath(new URL('../pages/', import.meta.url));
