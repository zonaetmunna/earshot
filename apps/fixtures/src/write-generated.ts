/**
 * Write `manifest.json` and `tasks/*.yaml` from the catalogue.
 * Run: `pnpm --filter @earshot/fixtures generate`
 */
import { mkdir, readdir, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { buildTaskFiles, renderIndexHtml, renderManifestJson } from './generate.ts';
import { FIXTURES_ROOT, MANIFEST_PATH, PAGES_DIR } from './index.ts';

const tasksDir = join(FIXTURES_ROOT, 'tasks');
await mkdir(tasksDir, { recursive: true });

const files = buildTaskFiles();
const wanted = new Set([...files.keys()].map((p) => p.replace(/^tasks\//, '')));
for (const name of await readdir(tasksDir)) {
  if (name.endsWith('.yaml') && !wanted.has(name)) await rm(join(tasksDir, name));
}
for (const [rel, text] of files) await writeFile(join(FIXTURES_ROOT, rel), text);
await writeFile(MANIFEST_PATH, renderManifestJson());
await writeFile(join(PAGES_DIR, 'index.html'), renderIndexHtml());
console.log(`fixtures: wrote manifest.json, pages/index.html and ${files.size} task files`);
