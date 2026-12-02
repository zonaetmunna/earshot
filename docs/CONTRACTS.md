# Contracts and ownership

This file explains the shared types and who owns which folder. Four builders work in
parallel. Each builder changes **only** their own folders. Everybody reads
`packages/core/src/types.ts`; nobody changes it without a note in the "Change log" below.

## Who owns what

| Builder | Folders                                                                                 | Main job                                                                                                                             |
| ------- | --------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| A       | `packages/core/src/runner/`                                                             | Playwright + virtual screen reader, perception firewall, hybrid executor, success checker, safety guard, task YAML loader, diagnoser |
| B       | `packages/core/src/agent/`, `packages/core/src/providers/`, `packages/core/src/report/` | Agent loop, prompts, stuck detector, request/token ledger, LLM providers, response cache and replay, `run.json` and `report.md`      |
| C       | `packages/bench/`, `apps/fixtures/`                                                     | Fixture pages, benchmark cases and labels, run matrix, scoring, results table                                                        |
| D       | `packages/cli/`, `apps/dashboard/`, `action/`                                           | `earshot` CLI, static dashboard with audio replay, GitHub Action                                                                     |

Shared (change only with agreement): `packages/core/src/types.ts`,
`packages/core/src/index.ts`, root config files (`package.json`, `pnpm-workspace.yaml`,
`tsconfig.base.json`, `eslint.config.js`, `.github/`). If you need a new dependency or a
root change, ask for it; do not add it yourself.

Each stub `index.ts` already exports the names other builders will import. Keep those
names and signatures, or agree on a change first.

## How data flows

```
task.yaml --(TaskSpecYamlSchema)--> TaskSpec
TaskSpec --> JourneySessionFactory (A) --> JourneySession
JourneySession + LlmProvider (B) --> runJourney (B) --> JourneyResult
JourneyResult[] --> buildJourneyReport (B) --> JourneyReport --> Report (run.json)
Report --> renderMarkdown (B) --> report.md / PR comment (D)
Report --> dashboard (D)
BenchmarkCase + JourneyResult --> BenchmarkResult --> BenchmarkSummary (C)
```

## The types, in short

All data types that cross a boundary have a **zod schema**. The TypeScript type is
inferred from the schema, so the two always match.

### Task spec

- `TaskSpecYamlSchema` parses one YAML file (snake_case keys) and returns a `TaskSpec`
  (camelCase). Unknown keys are an error.
- `TaskSpec`: `id`, `goal`, `startUrl`, `testData`, `success`, `maxSteps`, `budget`,
  `safety`, `repeats`.
- `success` is a `SuccessCheck`: `mode: 'any' | 'all'` and a list of conditions
  (`url_matches`, `text_visible`, `selector_exists`). The **runner** checks it, never the
  agent.
- `budget` counts steps, minutes, LLM requests and tokens. No dollars (zero-cost rule).
- `testData` values never reach the LLM. The agent types `{{email}}`; the runner
  substitutes the real value.
- The YAML loader (A) expands `${ENV}` values before it calls the schema.

### Screen-reader commands

- `SrCommand`: the commands the runner can execute (`read_next`, `next_heading`,
  `next_form_field`, `activate`, `type_text`, `press_key`, ...). Full list:
  `SR_COMMAND_NAMES`. See DESIGN.md 4.1.
- `MetaCommand`: agent-only tools (`note`, `done`, `give_up`). They never reach the runner.
- `AgentAction = SrCommand | MetaCommand`. Validate every LLM tool call with
  `AgentActionSchema`. Use `isSrCommand()` to split them.
- `stepCost()`: `list_elements` costs 3 steps, everything else 1.

### Observation (the perception firewall)

- `SrObservation = { spoken: string[]; event?: SrEvent }`. **Spoken lines only.** Never add
  HTML, URLs, selectors, the accessibility tree or screenshots.
- `ScreenReaderSession`: `start(url)`, `perform(cmd)`, `spoken()`, `close()`.
  `perform` returns only the new spoken lines.
- `JourneySession` extends it with `cursorKey()` (an opaque hash for loop and focus-trap
  detection; never put it in a prompt) and `checkSuccess()`.
- ESLint blocks `playwright`, `@guidepup/*`, `axe-core` and `../runner` imports inside
  `agent/`, `providers/` and `report/`.

### LLM providers

- `LlmProvider`: `kind`, `model`, `chat(request)`. The request has messages and tools; the
  response has tool calls, usage and `fromCache`.
- `ProviderKind`: `ollama`, `gemini`, `github-models`, `groq`, `openai-compatible`, `fake`,
  `replay`. All network providers are free tiers. Use plain `fetch`; no paid SDK.
- `ProviderConfig.apiKeyEnv` is the **name** of an env var, never the key.
- `ResponseCache`: key = hash(model + request). Required. `replay` answers only from the
  cache and fails with `cache_miss` otherwise.
- **Tests never call a network LLM.** Use the `fake` (scripted) provider or `replay`.
- `LlmUsage` counts `requests`, `inputTokens`, `outputTokens`, `cachedRequests`.

### Findings and WCAG

- `Symptom`: what the stuck detector sees (`loop`, `possible_focus_trap`, `no_progress`,
  `silent_control`, `false_completion`, ...).
- `BarrierType`: the likely cause (`div_as_button`, `unannounced_error`, ...).
- `BARRIER_WCAG` maps each barrier type to fixed WCAG 2.2 criteria. The LLM never
  invents WCAG numbers.
- `Finding`: barrier type, symptom, step, confidence, WCAG list, cause, fix hint,
  evidence (transcript lines, optional axe summary), links.
- `Diagnoser`: runs on the runner side after a run. It may read the DOM and run axe-core.

### Results and report

- `JourneyResult`: one run (one repeat): status, steps, findings, usage, success.
- `JourneyReport`: one task over all repeats, with a `verdict` (`completed`, `stuck`,
  `flaky`, `error`, `not_testable`).
- `Report` (`ReportSchema`, `schema: "earshot.report/v1"`): the `run.json` file. It
  always has the `disclaimer` ("triage, not certification"). JSON keys are camelCase.

### Benchmark

- `BenchmarkCase`: a flow variant (`clean` or a barrier variant), its task file, whether
  it is completable, and its seeded `Barrier` list (ground truth with a step window).
- `BenchmarkResult`: one run of one case by the agent or by axe-core, with tp/fp/fn.
- `BenchmarkSummary`: one row of the results table (rates from 0 to 1).

## Code rules

- TypeScript strict, ESM. Relative imports use the `.ts` extension
  (`import { x } from './x.ts'`). Node 24+ runs `.ts` files directly; we do not compile
  for development.
- No TypeScript `enum` or `namespace` (we use `erasableSyntaxOnly`). Use `as const`
  arrays and union types.
- Small modules, clear names, errors with a clear message, unit tests with Vitest.
- Run before you finish: `pnpm lint`, `pnpm typecheck`, `pnpm test`.

## Change log for types.ts

- 2026-12-02: first version.
- 2026-12-02 (integration):
  - New barrier type `auto_moving_content` with WCAG `2.2.2` (Pause, Stop, Hide). The
    carousel auto-advance case uses it instead of `unknown`.
  - New `BenchmarkSummarySchema`, `BENCH_SUMMARY_SCHEMA_ID` and `BenchSummaryFileSchema`
    (the dashboard's `data/bench/*.json` file, with an optional `note`).
    `BenchmarkSummary` is now inferred from the schema.
  - New `BASELINE_MODEL` (`baseline-rules`) and `modelLabel(model, provider)`. The
    baseline agent runs under provider kind `fake`, and reports show it as "no LLM".
  - `RunJourneyOptions.provider` is optional when `policy` is given. `AgentPolicy` can
    give its own `stuckConfig` (`RunJourneyOptions.stuck` still wins).
  - `createProvider(config, opts?)` and `buildJourneyReport(runs, opts?)` have optional
    second arguments.
  - Runner: `createDiagnosedSession(opts)` returns a session plus the rule diagnoser
    bound to it. `url_matches` means: plain-text substring, a glob with `*`, or
    `re:<regex>`.
