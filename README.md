# Earshot (working name)

**An open-source, CI-native screen-reader journey agent.**

Earshot sends an agent through real tasks on your website, like "create an account" or
"add to cart and check out". The agent **cannot see the page**. It only hears what a
screen reader says, and it can only use screen-reader commands (next item, next heading,
next form field, activate, type). When it gets stuck, Earshot tells you where, why, which
WCAG 2.2 criterion is involved, and how to fix it. You can listen to the whole session
again in the dashboard.

**Live dashboard (sample + baseline data):** https://zonaetmunna.github.io/earshot/

> **Triage, not certification.** Earshot finds likely barriers. It does not prove your
> site is accessible, and it does not replace testing with blind people or with real
> screen readers.

Status: **v0.1, early.** The runner, the agent loop, the benchmark, the CLI, the
dashboard and the GitHub Action work and have tests. The LLM path has only been tested
with scripted and recorded answers so far (see [Honest limitations](#honest-limitations)).

## Why

Rule checkers such as axe-core are fast and useful, but they look at one page state at a
time. They cannot tell you if a blind user can actually **finish** a task. Many real
problems only show up on the way: focus that never moves into a dialog, an error that is
never announced, a "button" that is really a `<div>`, a status message nobody hears.

Earshot tries the task the way a screen-reader user would, and reports where the journey
breaks. In our own benchmark (below), axe-core found 31% of the seeded barriers. Most of
the rest need a journey to show up.

## How it works

1. **Runner**: Playwright opens the page in Chromium and loads the
   [Guidepup virtual screen reader](https://github.com/guidepup/virtual-screen-reader).
   Every command returns only the spoken text.
2. **Perception firewall**: the agent never gets HTML, URLs, selectors or test-data
   values. Test data is masked as `{{email}}`. ESLint rules and canary tests check this.
3. **Agent loop**: a policy picks the next screen-reader command. The policy is an LLM
   (local or free tier), or the rule-based **baseline** agent (no LLM at all). A stuck
   detector notices loops, focus traps, silent controls and "said done, but not done".
4. **Success check**: the runner checks the task's success condition on the real page.
   The agent never sees this check.
5. **Diagnoser**: only after a failure, the runner side reads the DOM, runs axe-core and
   maps the problem to a fixed barrier type. The WCAG numbers come from a fixed table,
   never from the LLM.
6. **Report**: `run.json` and `report.md`, one sticky PR comment (GitHub Action), and a
   static dashboard with audio replay.

## Quick start (no LLM, no key, no cost)

You need Node 24 or newer and pnpm.

```bash
pnpm install
pnpm --filter @earshot/core exec playwright install chromium

# Terminal 1: the fixture site (small test pages, clean and with seeded barriers)
pnpm --filter @earshot/fixtures start          # http://127.0.0.1:4173

# Terminal 2: run two tasks with the baseline agent (rules only, 0 LLM requests)
node packages/cli/src/main.ts run --agent baseline --base-url http://127.0.0.1:4173 \
  --repeats 1 apps/fixtures/tasks/contact--clean.yaml \
  apps/fixtures/tasks/contact--unlabeled-input.yaml
```

You should see something like this:

```text
Completed              contact--clean
Stuck                  contact--unlabeled-input at step 36: Unlabeled input
```

The report is in `.earshot/runs/<time>/run.json` and `report.md`. Print it again with:

```bash
node packages/cli/src/main.ts report .earshot/runs/<time>/run.json
```

## Run it with an LLM, still at $0

Earshot never needs a paid API. All providers sit behind one interface, every answer is
cached, and `--replay` answers only from the cache (0 requests). See
[docs/ZERO-COST.md](docs/ZERO-COST.md).

**Local model with Ollama** (free and unlimited, but slow on a laptop; you need about
4 GB of free RAM):

```bash
ollama pull qwen3:4b-instruct
node packages/cli/src/main.ts run --provider ollama --model qwen3:4b-instruct \
  --base-url http://127.0.0.1:4173 apps/fixtures/tasks/contact--clean.yaml
```

> **Local model tip:** use an _instruct_ (non-thinking) model such as `qwen3:4b-instruct`. "Thinking" models (for example the plain `qwen3:4b` tag) write a long hidden reasoning before every answer, run out of output tokens, and never call a tool. On a CPU-only laptop the instruct model also answers much faster.

**Free API tiers** (no credit card). Put the key in an env var. Earshot stores only the
NAME of the env var, never the key.

| Provider                     | Flag                                                     | Key env var             |
| ---------------------------- | -------------------------------------------------------- | ----------------------- |
| Gemini (AI Studio free tier) | `--provider gemini`                                      | `GEMINI_API_KEY`        |
| GitHub Models                | `--provider github-models`                               | `GITHUB_TOKEN`          |
| Groq                         | `--provider groq`                                        | `GROQ_API_KEY`          |
| Any OpenAI-compatible server | `--provider openai-compatible --provider-base-url <url>` | `OPENAI_COMPAT_API_KEY` |

Useful flags: `--rpm` (free-tier rate limit), `--max-steps`, `--max-requests`,
`--max-tokens`, `--repeats`, `--replay`, `--fail-on blocker|any|never`. Run
`node packages/cli/src/main.ts run --help` to see all of them.

Free tiers change often. Check the current limits and model names on the day you sign up.

## Write your own task

```yaml
id: contact
goal: 'Send a message to the shop asking about delivery times.'
start_url: '${BASE_URL}/contact'
test_data:
  email: 'sam@example.com'
  message: 'When do you deliver to Berlin?'
success:
  text_visible: 'Thanks, we got your message'
budget:
  max_steps: 40
  max_minutes: 5
safety:
  allowed_origins: ['${BASE_URL}']
  forbid_activate_names: ['Delete account']
repeats: 3
```

`${VAR}` and `${VAR:-default}` come from the environment. Success can also be
`url_matches` (plain text, a glob with `*`, or `re:<regex>`) or `selector_exists`.

## The benchmark

`apps/fixtures` is a small shop with **21 flows and 60 cases**: 21 clean cases and 39
cases with one seeded barrier (focus trap, div used as a button, unlabeled input,
unannounced error, modal without focus, image CAPTCHA, and more). Each seeded barrier has
its barrier type and WCAG criteria as ground truth.

```bash
node packages/cli/src/main.ts bench --agent baseline --axe --repeats 1
```

This starts the fixture server, runs every case, runs axe-core on each start page, and
writes `results.json`, `RESULTS.md` and `leaderboard.json` to `.earshot/bench/`. It takes
about 2 minutes on a laptop.

First real results (2026-12-02, `--repeats 1`, no LLM):

| Tool                    | Clean flows done | Recall | Precision | FP rate | LLM requests |
| ----------------------- | ---------------: | -----: | --------: | ------: | -----------: |
| axe-core 4.14.1         |              n/a |    31% |      100% |      0% |            0 |
| baseline-rules (no LLM) |              62% |    31% |       46% |     19% |            0 |
| baseline-rules + axe    |              62% |    46% |       56% |     19% |            0 |

The baseline agent is a floor, not the product. It answers "how far do simple rules
get?", and an LLM agent must beat it. LLM rows are not published yet. Full output:
[benchmarks/2026-12-02-baseline/](benchmarks/2026-12-02-baseline/). How the numbers are
computed, and what they do not show: [docs/BENCHMARK.md](docs/BENCHMARK.md).

## GitHub Action

The action runs your task files against a preview URL and keeps **one sticky PR
comment** up to date. `agent: baseline` needs no key at all. See
[action/README.md](action/README.md).

## Dashboard

A static Next.js site (no server). It lists runs and shows each step, the findings with
WCAG links and fix hints, and an audio replay that uses the browser's speech synthesis.
It is checked with axe-core. See [apps/dashboard/README.md](apps/dashboard/README.md).

```bash
pnpm --filter @earshot/dashboard build   # writes apps/dashboard/out/
```

Files in `apps/dashboard/data/` whose names start with `sample-` are made-up demo data,
and the site labels them as samples. The other files are real output of the baseline
agent.

## Honest limitations

- **A virtual screen reader is not NVDA, JAWS or VoiceOver.** Real screen readers
  differ, and so do users. Check important findings with a real screen reader.
- **The LLM agent has not been benchmarked yet.** The OpenAI-compatible and Gemini
  clients are tested only against recorded reply shapes. The first live run against
  Ollama and a free tier is still to do.
- **The baseline agent is weak on purpose.** It fails 8 of the 21 clean flows (tabs,
  pagination, custom selects, settings toggles, and more), so its findings on those
  flows are false alarms.
- **The diagnoser uses page evidence.** After a failure it reads the DOM and runs
  axe-core, so some agent findings overlap with what axe alone would find.
- **Benchmark limits**: it is our own fixture site, seeded by us. The baseline run used
  one repeat. axe-core scans only the start page of each case.
- **Known gaps of the virtual screen reader** (Guidepup 0.33.0): it gives password inputs
  no role (Earshot adds "password text" itself), and it does not re-read a native
  checkbox after a real click.
- **Real clicks**: `activate` clicks the element under the virtual cursor. An agent can
  sometimes "click" a `<div>` that a real keyboard user could not reach.
- The GitHub Action has not run on real GitHub Actions yet.

## Related tools

Earshot is not the first journey agent. It aims to be open, low cost and CI-native, and
to publish a benchmark that anyone can reproduce.

- **axe-core / Lighthouse**: fast, reliable rule checks on one page state. Earshot uses
  axe-core inside its diagnoser and compares itself with it.
- **BrowserStack Screen Reader Experience Agent**: an AI agent with real NVDA in the
  cloud, so it is closer to what users hear. Closed, paid, in beta.
- **Evinced screen reader agent**: a similar idea, announced as still in their labs.
- **A11yGent**: an open project that plans the same idea, including a seeded-barrier
  benchmark. It was not released yet when we checked.
- **TaskAudit and InterA11y** (research papers): LLM agents for mobile TalkBack tasks and
  for WCAG criterion audits.
- **accessibility-agent (michaelli28)**: LLM flows on Playwright ARIA snapshots. Earshot
  is stricter: its agent only hears the screen reader.
- **accessibility-evidence-engine**: Guidepup transcripts plus a sticky PR comment.
  Earshot adds the agent that does the journey.
- **Tactual**: estimates the cost of screen-reader navigation from snapshots. It could
  complement Earshot.
- **Guidepup**: the screen-reader driver and virtual screen reader that Earshot is built
  on.

## Roadmap

- First live LLM rows in the benchmark: a local Ollama model and two free API tiers,
  with the response cache published so anyone can replay them for free.
- Run axe-core on every page state of the clean path, not only the start page.
- A step window for each seeded barrier, so the benchmark also checks _where_ a finding
  is.
- Detect canvas apps, cross-origin iframes and closed shadow DOM as "not testable".
- Real NVDA mode on Windows runners through Guidepup, then a VoiceOver mode.
- Expo web, and later native mobile screens.
- Upstream fixes to the virtual screen reader (checkbox state, password role).

## Repo layout

| Path                           | What it is                                                |
| ------------------------------ | --------------------------------------------------------- |
| `packages/core/src/types.ts`   | The shared contract (types and zod schemas)               |
| `packages/core/src/runner/`    | Playwright + virtual screen reader, success check, safety |
| `packages/core/src/agent/`     | Agent loop, prompts, stuck detection, baseline agent      |
| `packages/core/src/providers/` | LLM providers (Ollama, free APIs, fake, replay, cache)    |
| `packages/core/src/report/`    | `run.json` and `report.md`                                |
| `packages/bench/`              | Benchmark harness and scoring                             |
| `packages/cli/`                | The `earshot` command                                     |
| `apps/fixtures/`               | Fixture shop: clean pages and seeded barriers             |
| `apps/dashboard/`              | Static Next.js dashboard with audio replay                |
| `action/`                      | GitHub Action                                             |
| `benchmarks/`                  | Published benchmark results                               |

## Develop

```bash
pnpm install
pnpm --filter @earshot/core exec playwright install chromium
pnpm lint
pnpm format:check
pnpm typecheck
pnpm test
```

Tests never call a network LLM. They use a scripted provider and recorded answers.
Browser tests are skipped with a clear message when Chromium is not installed.

More: [docs/DESIGN.md](docs/DESIGN.md), [docs/CONTRACTS.md](docs/CONTRACTS.md),
[docs/BENCHMARK.md](docs/BENCHMARK.md), [docs/ZERO-COST.md](docs/ZERO-COST.md).

## Licence

Apache-2.0. See [LICENSE](LICENSE).
