/**
 * Benchmark command line.
 *
 *   node packages/bench/src/cli.ts [options]
 *
 * Options:
 *   --agent baseline   Run the rule-based baseline agent: real browser, no LLM, no cost.
 *   --agent oracle     Run the deterministic fake agent (pipeline check, no browser).
 *   --axe              Run the axe-core baseline in headless Chromium.
 *   --repeats N        Repeats per case for agents (default: from the task files).
 *   --filter WORD      Only cases whose id contains WORD (can repeat).
 *   --manifest PATH    Manifest file (default: apps/fixtures/manifest.json).
 *   --base-url URL     Use a running site instead of starting the fixture server.
 *   --out DIR          Output folder (default: .earshot/bench).
 *
 * LLM agents use `createCoreAgent({ provider })` from this package.
 */
import { parseArgs } from 'node:util';
import { NAMED_AGENTS, runFixtureBenchmark, type NamedAgent } from './run-fixtures.ts';
import { DEFAULT_MANIFEST_PATH } from './manifest.ts';

const { values } = parseArgs({
  options: {
    agent: { type: 'string', multiple: true, default: [] },
    axe: { type: 'boolean', default: false },
    repeats: { type: 'string' },
    filter: { type: 'string', multiple: true, default: [] },
    manifest: { type: 'string', default: DEFAULT_MANIFEST_PATH },
    'base-url': { type: 'string' },
    out: { type: 'string', default: '.earshot/bench' },
  },
});

function isNamedAgent(name: string): name is NamedAgent {
  return (NAMED_AGENTS as readonly string[]).includes(name);
}

async function main(): Promise<void> {
  const agents = values.agent.map((name) => {
    if (!isNamedAgent(name)) {
      throw new Error(`unknown --agent "${name}" (use ${NAMED_AGENTS.join(' or ')})`);
    }
    return name;
  });
  const out = await runFixtureBenchmark({
    agents,
    axe: values.axe,
    ...(values.repeats !== undefined ? { repeats: Number(values.repeats) } : {}),
    filter: values.filter,
    manifestPath: values.manifest,
    ...(values['base-url'] !== undefined ? { baseUrl: values['base-url'] } : {}),
    outDir: values.out,
    onProgress: (e) => {
      if (e.kind === 'error') console.error(`  error  ${e.caseId}: ${e.message}`);
      else if (e.kind === 'axe') console.log(`  axe    ${e.caseId}: ${e.violations} violations`);
      else console.log(`  agent  ${e.caseId} #${e.repeatIndex}: ${e.status}`);
    },
  });
  console.log(`\nbench: wrote ${out.markdown}\nbench: wrote ${out.json}`);
  if (out.errors > 0) console.log(`bench: ${out.errors} errors (see results.json)`);
}

main().catch((err: unknown) => {
  console.error(`bench: ${err instanceof Error ? err.message : String(err)}`);
  process.exitCode = 1;
});
