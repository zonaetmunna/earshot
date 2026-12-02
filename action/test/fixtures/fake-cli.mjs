// Stands in for `earshot run` in tests: writes a small run.json and prints the JSON line.
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const args = process.argv.slice(2);
const out = args[args.indexOf('--out') + 1];
const dir = join(out, 'test-run');
mkdirSync(dir, { recursive: true });
const report = {
  schema: 'earshot.report/v1',
  generatedAt: '2026-12-02T10:00:00.000Z',
  tool: { name: 'earshot', version: '0.0.0' },
  provider: 'github-models',
  model: 'm',
  usage: { requests: 1, inputTokens: 10, outputTokens: 2, cachedRequests: 0 },
  journeys: [
    {
      taskId: 'a',
      goal: 'g',
      verdict: process.env.FAKE_VERDICT ?? 'stuck',
      repeats: { total: 1, completed: 0, stuckSamePlace: 1 },
      findings: [],
      runs: [],
    },
  ],
  disclaimer: 'Triage, not certification.',
};
writeFileSync(join(dir, 'run.json'), JSON.stringify(report));
writeFileSync(
  join(dir, 'args.json'),
  JSON.stringify({ args, key: process.env.EARSHOT_API_KEY ?? null }),
);
console.error('log lines go to stderr');
console.log(
  JSON.stringify({
    runJson: join(dir, 'run.json'),
    reportMd: join(dir, 'report.md'),
    failed: false,
  }),
);
