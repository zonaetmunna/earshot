# Earshot benchmark

This file explains how the Earshot benchmark works, how to run it, and what the numbers
mean. The numbers are only useful if you also know their limits, so those are here too.

## What is in it

The fixture site in `apps/fixtures` is a small, fake shop. It has **21 flows** (sign up,
log in, search, add to cart, check out, contact, newsletter, filter a list, confirm in a
modal, date picker, custom select, tabs, accordion, pagination, cookie banner, password
reset, multi-step form, upload, settings toggle, delete with confirm, carousel).

Each flow has one **clean** variant and 1 to 3 **barrier** variants. Together that is
**60 cases**: 21 clean and 39 with exactly one seeded barrier. The page picks the variant
from `?variant=` in the URL.

| Barrier type             | Seeded | WCAG 2.2            | Kind      |
| ------------------------ | -----: | ------------------- | --------- |
| `div_as_button`          |      6 | 2.1.1, 4.1.2        | blocking  |
| `icon_button_no_name`    |      6 | 1.1.1, 4.1.2        | blocking  |
| `unannounced_status`     |      6 | 4.1.3               | degrading |
| `unlabeled_input`        |      3 | 1.3.1, 3.3.2, 4.1.2 | blocking  |
| `modal_no_focus`         |      3 | 2.4.3               | blocking  |
| `unannounced_error`      |      2 | 3.3.1, 4.1.3        | blocking  |
| `missing_headings`       |      2 | 1.3.1, 2.4.6        | degrading |
| `custom_select_no_aria`  |      2 | 4.1.2               | blocking  |
| `label_mismatch`         |      2 | 2.5.3               | degrading |
| `redundant_entry`        |      2 | 3.3.7               | degrading |
| `focus_trap`             |      1 | 2.1.2               | blocking  |
| `image_captcha`          |      1 | 3.3.8, 1.1.1        | blocking  |
| `wrong_reading_order`    |      1 | 1.3.2               | degrading |
| `date_picker_mouse_only` |      1 | 2.1.1               | blocking  |
| `auto_moving_content`    |      1 | 2.2.2               | degrading |

The single source of truth is `apps/fixtures/src/catalogue.ts`. The command
`pnpm --filter @earshot/fixtures generate` writes `manifest.json`, the 60 task files in
`apps/fixtures/tasks/` and the index page from it. A test checks that they stay in sync.

Every page also hides 4 **canary** words (in an HTML comment, CSS content, a `data-*`
attribute and hidden text). If a canary ever shows up in what the agent heard, the
perception firewall has a leak. Tests check this.

## How to run it

You need Chromium for Playwright once:

```bash
pnpm --filter @earshot/core exec playwright install chromium
```

Then:

```bash
# Baseline agent (rules, no LLM) and axe-core, 1 repeat per case: about 2 minutes
node packages/cli/src/main.ts bench --agent baseline --axe --repeats 1

# Only some cases
node packages/cli/src/main.ts bench --agent baseline --filter contact --filter login

# An LLM agent (free): a local Ollama model, or a free API tier
node packages/cli/src/main.ts bench --agent llm --provider ollama --model qwen3:4b-instruct --repeats 1
node packages/cli/src/main.ts bench --agent llm --provider groq --rpm 20 --repeats 1

# Replay an LLM run from the response cache: 0 requests
node packages/cli/src/main.ts bench --agent llm --provider groq --replay --repeats 1
```

The command starts the fixture server itself (use `--base-url` for a server that is
already running). It writes three files to `.earshot/bench/` (change it with `--out`):

- `results.json`: every run, every finding, the matches, errors and unmapped axe rules.
- `RESULTS.md`: the results table and the recall per barrier type.
- `leaderboard.json`: the summary rows for the dashboard (`earshot.bench-summary/v1`).
  Copy it to `apps/dashboard/data/bench/` to show it on the leaderboard page.

`pnpm --filter @earshot/bench bench ...` runs the same thing without the main CLI.

## The agents

| Agent            | What it is                                                                                                                                                                                  | Use it for                                   |
| ---------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------- |
| `baseline-rules` | Simple rules, no LLM. Real browser and virtual screen reader. Fills fields whose spoken label matches a test-data name, then presses the button that best matches the goal. Up to 3 rounds. | The floor that an LLM agent must beat. Free. |
| LLM agent        | The real agent loop with any free provider (Ollama, Gemini, GitHub Models, Groq, OpenAI-compatible).                                                                                        | The real result.                             |
| `oracle`         | A fake that reads the answers and makes planned mistakes. No browser.                                                                                                                       | Checking that the scoring pipeline works.    |
| axe-core         | axe-core rules on the start page of each case. Rules are mapped to barrier types.                                                                                                           | The rule-checker comparison.                 |

"Agent + axe" rows count a barrier as found when the agent or axe-core found it.

## The metrics

| Metric           | Meaning                                                                            |
| ---------------- | ---------------------------------------------------------------------------------- |
| Clean done       | Clean cases that most repeats completed. Higher is better.                         |
| Recall           | Seeded barriers found / seeded barriers, on barrier cases.                         |
| Precision        | Findings that match a seeded barrier / all findings, on barrier cases.             |
| FP rate          | Clean runs with at least one **blocking** finding (a false alarm).                 |
| Outcome acc.     | Runs where "completed" matches what we expect (completable or blocked).            |
| Req/task         | LLM requests per run. Free tiers count requests, so we report requests, not money. |
| Steps (mean/p90) | Screen-reader steps per run.                                                       |

**How a finding matches a seeded barrier:**

- The same barrier type is a match.
- The same **family** is also a match. For example `div_as_button` and
  `custom_select_no_aria` are both "operable". A finding of type `unknown` is matched
  through its symptom (for example `silent_control` points to "operable" and "name").
- Each finding matches at most one barrier. A second finding for a barrier that is
  already found is a duplicate. It is not a true positive and not a false positive.
- Barriers can have a step window (the finding's step must be inside it, plus or minus
  3 steps). No case has one yet, so the location of a finding is not checked today.

## First results (2026-12-02)

Command: `earshot bench --agent baseline --axe --repeats 1`. Full output:
[benchmarks/2026-12-02-baseline/](../benchmarks/2026-12-02-baseline/).

| Tool                    | Clean done | Recall | Precision | FP rate | Outcome acc. | Requests |
| ----------------------- | ---------: | -----: | --------: | ------: | -----------: | -------: |
| axe-core 4.14.1         |        n/a |    31% |      100% |      0% |          n/a |        0 |
| baseline-rules (no LLM) |        62% |    31% |       46% |     19% |          65% |        0 |
| baseline-rules + axe    |        62% |    46% |       56% |     19% |          65% |        0 |

What this shows:

- **axe-core is precise but narrow.** It found every unlabeled input, every icon button
  without a name and both missing-heading pages, with no false alarm. It found nothing
  for focus, announcements, modals, CAPTCHA or keyboard-only widgets, as expected for a
  single-state rule checker.
- **Simple rules already find different barriers.** The baseline found 3 of 6
  div-as-button cases, the mouse-only date picker and a custom select that axe missed.
  So agent + axe beats either one alone (46% recall).
- **The baseline is weak.** It completes only 13 of 21 clean flows. The other 8 (tabs,
  pagination, custom selects, settings toggles, modal confirm, add to cart, filter list,
  upload) give false alarms, which is why its FP rate is 19%. An LLM agent should do much
  better here; that is the next measurement.

## What these numbers do not show

- **No LLM rows yet.** The first live runs (Ollama and free API tiers) are the next step.
- **Our own site, our own barriers.** The fixture shop is small and seeded by us. Real
  sites are bigger and messier.
- **One repeat.** The baseline is close to deterministic, so we used one repeat. LLM runs
  should use 3 repeats to measure stability.
- **The diagnoser reads the page.** After a failure it uses the DOM and axe-core to name
  the barrier. So part of the agent's recall comes from page evidence, not from what the
  agent heard. The agent itself still never sees the page.
- **axe-core sees only the start page.** It cannot see a barrier that appears after an
  interaction (an opened modal, an error after submit). Scanning every page state of the
  clean path is on the roadmap.
- **Virtual screen reader, not NVDA.** Guidepup's virtual screen reader is close to real
  screen readers but not the same.
- **Real clicks.** `activate` clicks the element under the virtual cursor. An agent can
  sometimes "click" a `<div>` that a keyboard user could not use, so some blocking
  barriers can be passed. This lowers blocked detection, and we report it as it is.

## Add a new case

1. Add the flow or the variant to `apps/fixtures/src/catalogue.ts` (and the markup to
   `apps/fixtures/pages/flows/<flow>.html`, using `data-only` / `data-not` for the
   variant).
2. Run `pnpm --filter @earshot/fixtures generate`.
3. Add a keyboard walker in `apps/fixtures/src/walkers.ts`, so the browser test proves
   that the clean variant can be finished with the keyboard.
4. Run `pnpm test`.
