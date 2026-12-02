/**
 * Serve the fixture site: `pnpm --filter @earshot/fixtures start`
 * Set PORT to choose the port (default 4173).
 */
import { PAGES_DIR } from './index.ts';
import { startFixtureServer } from './server.ts';

const port = Number(process.env['PORT'] ?? 4173);
const server = await startFixtureServer({ root: PAGES_DIR, port });
console.log(`fixtures: serving ${PAGES_DIR} at ${server.url}/`);
console.log(`fixtures: open ${server.url}/index.html for the list of flows`);
