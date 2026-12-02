# @earshot/bench

The Earshot benchmark harness. It runs an agent (and axe-core, for comparison) over the
cases in `apps/fixtures/manifest.json`, compares the findings with the seeded barriers and
writes `results.json` and a Markdown table (`RESULTS.md`).

## Quick start

```sh
# The rule-based baseline agent (real browser, no LLM) and the axe-core baseline:
pnpm --filter @earshot/bench bench --agent baseline --axe --repeats 1 --out .earshot/bench

# The same from the main CLI (also writes leaderboard.json for the dashboard):
node packages/cli/src/main.ts bench --agent baseline --axe --repeats 1

# Pipeline check with the fake "oracle" agent and the real axe-core baseline:
pnpm --filter @earshot/bench bench --agent oracle --axe --repeats 1 --out .earshot/bench
```

The script starts the fixture server itself. Use `--base-url` for a site that is already
running, and `--filter signup` to run only some cases. axe-core needs Chromium
(`npx playwright install chromium`).

The oracle agent is a **fake**: it reads the answers and makes a few planned mistakes.
Its numbers only show that the pipeline works. The **baseline** agent
(`createBaselineAgent()`) is real: it drives Chromium and the virtual screen reader with
simple rules and no LLM. Real models are plugged in with `createCoreAgent({ provider })`,
which uses the runner, the diagnoser and the agent loop from `@earshot/core`.

## Metrics

| Metric                | Meaning                                                                      |
| --------------------- | ---------------------------------------------------------------------------- |
| Clean done            | Clean cases where most repeats completed.                                    |
| Recall                | Seeded barriers found / seeded barriers (runs on barrier cases).             |
| Precision             | Findings that match a seeded barrier / all findings (runs on barrier cases). |
| FP rate               | Clean runs with at least one blocking finding.                               |
| Outcome acc.          | Runs where "completed" equals the expected outcome.                          |
| Blocked detection     | Runs on blocked cases that did not complete.                                 |
| Req/task, tokens/task | LLM use per run. Free tiers count requests, so we do too.                    |
| Steps (mean/p90)      | Steps per run. p90 uses the nearest-rank method.                             |
| Stability             | Cases where all repeats agree on "completed".                                |

### How a finding matches a barrier

- Same barrier type: a match.
- Same **family** (for example `div_as_button` and `custom_select_no_aria` are both
  "operable"): also a match. A finding of type `unknown` uses its symptom; for example
  `silent_control` points to the "operable" and "name" families.
- If a barrier has a `stepWindow`, the finding's step must be inside it (plus or minus 3).
- One finding matches one barrier. A second finding for a barrier that is already found
  is a **duplicate**: it is not a true positive and not a false positive.
- Use `mode: 'exact'` for the strict version.

### axe-core

The axe baseline scans the **start page** of each case once. Rules that map to a barrier
type (see `AXE_RULE_BARRIER`) become findings. Other violations are listed under
`axeUnmapped` in `results.json`, but they are not scored. "Agent + axe" rows count a
barrier as found when either tool found it.

## Library use

```ts
import {
  createTaskLoader,
  loadManifest,
  runBenchmark,
  summariseDetailed,
  toBenchmarkCase,
} from '@earshot/bench';

const { manifest, root } = await loadManifest();
const cases = manifest.cases.map(toBenchmarkCase);
const run = await runBenchmark({
  cases,
  loadTask: createTaskLoader({ root, baseUrl: 'http://127.0.0.1:4173' }),
  agents: [myAgent], // anything with { provider, model, run() }
});
const rows = summariseDetailed(cases, run.results);
```

## Tests

`pnpm --filter @earshot/bench test`. The metric tests use a small world where every number
can be checked by hand. The browser test (headless Chromium) checks the fixture site: no
page errors, keyboard walkers pass clean flows and fail blocking ones, and axe finds
nothing on clean pages. It is skipped with a message when Chromium is missing. No test
calls an LLM or the network.
