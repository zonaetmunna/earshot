# Technical design: Screen-Reader Journey Agent

> 💰 **Zero-cost rule:** this project must cost $0. Where this design names a paid service, `ZERO-COST.md` replaces it.

Status: draft v0.1 (2 Dec 2026). Working name: **Earshot** (see brand options below).
Licence: Apache-2.0 (see section 8).

> **Read this first.** This tool is **triage, not certification**. It finds likely
> places where a blind screen-reader user would get stuck. It does not prove that a
> site is accessible, it does not replace a WCAG audit, and it does **not** replace
> testing with blind people. Every finding needs a human to confirm it.

Items marked **(unverified)** were not confirmed against a primary source on 2 Dec 2026.
A full list is in section 13.

## Brand name options

| Name | Why | Note |
|---|---|---|
| **Earshot** | "Within earshot": the agent only knows what it can hear. Short, easy to say. | npm/GitHub name not checked (unverified) |
| **Hearpath** | Says what it does: walks a path by listening. | not checked (unverified) |
| **Spoken Route** | Clear for non-native speakers. CLI could be `sroute`. | not checked (unverified) |

Recommendation: **Earshot** (CLI: `earshot`). Below, "Earshot" means this project.

---

## 1. Problem, users, goals

### 1.1 The problem in numbers

| Fact | Source (from research file) |
|---|---|
| 95.9% of the top 1 million home pages fail WCAG (up from 94.8%). | WebAIM Million 2026 |
| Automated rule checkers find only about 30 to 40% of accessibility issues. | widely quoted range; research file |
| The European Accessibility Act (EAA) is enforced since June 2025. | Level Access, 2026 |
| US ADA Title II web rule deadlines: April 2027 (large public bodies) and April 2028 (smaller ones). | Federal Register, 20 Apr 2026 |

The missing 60 to 70% are mostly **journey problems**: things you only notice when you
try to *do* something. Examples: a "Buy" button that is a `<div>`, a modal that does not
move focus, an error message that is never announced. A rule checker looks at one page
state. A blind user moves through many states in order.

Today, the only way to find these problems is a human tester with a screen reader. That
is slow and expensive, so most teams never do it, or do it once a year.

**The question Earshot answers:** "Can someone who only hears the page actually finish
this sign-up / checkout / contact form? If not, where and why do they get stuck?"

### 1.2 Users

| User | What they want | How they use Earshot |
|---|---|---|
| Frontend teams | Catch journey breakers before merge | GitHub Action on PRs, CLI locally |
| Accessibility specialists | Faster triage before a manual audit; evidence for devs | CLI + dashboard, audio replay to share |
| Open-source maintainers | Free, honest a11y signal without a paid tool | GitHub Action with their own API key or a local model |
| Government web teams (ADA 2027/2028, EAA) | Check key public-service flows often, cheaply | Scheduled CI run, Markdown report for tickets |

### 1.3 Goals

1. An LLM agent completes real journeys using **only** spoken screen-reader output and
   **only** screen-reader commands.
2. When it fails, the report shows **the step, the transcript, the likely cause, the
   WCAG mapping and a fix hint**.
3. A public, repeatable **eval suite** that measures how good the agent is
   (completion rate, barrier recall and precision, false positives, cost).
4. Cheap to run: under **$0.05 per journey** with the default model; hard cost caps.
5. Three ways to run: CLI, GitHub Action (PR comment), Next.js dashboard with audio replay.

### 1.4 Non-goals

- Not a WCAG conformance checker or certificate. No "pass" badge.
- Not a replacement for blind user testing or for real NVDA/JAWS/VoiceOver testing.
- Not a visual checker (contrast, zoom, reflow, 2.4.11 Focus Not Obscured are out of
  scope: a screen-reader-only agent cannot perceive them).
- Not a load or security scanner. It must not run against sites you do not own or
  have permission to test.
- No automatic fixing of code in v1.

---

## 2. How Earshot is different

**Positioning:** *the open-source, CI-native screen-reader journey agent.* Free, runs
locally on the Guidepup virtual screen reader, with optional real NVDA/VoiceOver later.
The headline contribution is the **first public, reproducible web-journey
seeded-barrier benchmark**, with a leaderboard across LLMs and a comparison with axe-core.
We do **not** claim to be the first journey agent. We only claim "first" for the
combination of an open benchmark + CI-native open-source tool.

Competitor overlap below is an estimate (from the coordinator's check on 2 Dec 2026).

| Tool | What it does | Journeys? | Perception | Open? | Overlap | Gap Earshot fills |
|---|---|---|---|---|---|---|
| axe-core / Lighthouse | Rule checks on one page state (DOM) | No | DOM | Open (axe-core MPL-2.0, unverified) | low | Cannot tell if a task is finishable; misses focus/announcement problems |
| BrowserStack Screen Reader Experience Agent | AI agent walks plain-English journeys with **real NVDA** in the cloud; 12 WCAG-mapped checks; audio and video logs | Yes | Real NVDA only | **Closed, paid, beta on request**; no CI mentioned | ~80% | Open source, local, own API key or local model, CI + PR comments, published benchmark |
| Evinced "screen reader actor agent" | Agent acting as a SR user; opens Jira tickets | Yes | unknown | **Closed**, "still in our labs", trials only | ~70% | Same as above; usable today |
| A11yGent (github.com/Kuderbe/A11yGent) | Plans the same idea, including a seeded-barrier mutation benchmark | Planned | planned | MIT | concept ~75%, delivered ~5% | README says it does not work yet (first release planned Q4 2026, 0 stars). Earshot must **ship first and ship evidence**. Cite it honestly. |
| TaskAudit (arXiv 2510.12972, CHI 2026) | Research: LLM agents through a TalkBack proxy on **Android**; recall 0.62, ~$0.61 per screen | Within-screen tasks | SR proxy (mobile) | Paper | method overlap, different platform | Earshot is web, CI-native, ~$0.03 per journey; TaskAudit is a model for our mobile stretch |
| InterA11y (arXiv 2610.39488) | Research: LLM agent with rubrics + inspection tools audits WCAG criteria; uses Guidepup virtual SR to reproduce output | No (criterion audit) | DOM + tools + virtual SR | Paper; no code found (unverified) | low to medium | Earshot tests *task completion* by a blind-only agent |
| michaelli28/accessibility-agent | LLM "flow" command on Playwright **ARIA snapshots**; GitHub job summaries; small bench | Yes (flows) | ARIA snapshot (sees the tree, not SR-only) | Open (licence unverified) | medium | Earshot is strictly SR-only (perception firewall + canary tests) and has a larger, labelled barrier benchmark |
| Elizabeth1979/accessibility-evidence-engine | Guidepup transcript "judge" + GitHub Action with one sticky PR comment | No agent journeys | Virtual SR transcript | Apache-2.0 | medium (CI side) | Earshot adds the agent that *does* the journey; we can learn from its sticky-comment pattern |
| Tactual (tactual-dev, npm) | Estimates SR navigation *cost* from Playwright snapshots; heuristic announcements; MCP server | Path cost, not an attempt (unverified) | Accessibility snapshot | Open (licence unverified) | low | Earshot actually tries the task; Tactual could be a complement |
| Guidepup (driver) | Library to drive NVDA/VoiceOver, plus a virtual SR | No (a driver) | Real or virtual SR | MIT | n/a | Earshot is built **on top of** Guidepup |

Honest position: BrowserStack (and probably Evinced) use real screen readers, so their
output is closer to what users hear. Earshot does not claim higher accuracy. It claims
**openness, low cost, a CI-native workflow, and a public reproducible benchmark**.

**Speed matters.** A11yGent plans the same benchmark idea. So the plan publishes a usable
**v0.1 CLI + first benchmark results by the end of Week 3** (see TASKS.md), then adds the
dashboard, Action polish and real-app runs.

---

## 3. Architecture

### 3.1 Diagram

```
 task.yaml ─┐                                        ┌──────────────────────────┐
            v                                        │  LLM provider             │
 ┌──────────────────┐   spoken text only   ┌──────────────────┐  tool call  │ (Claude Haiku 5.5 /   │
 │   CLI / Action /  │ ───────────────────> │   AGENT LOOP     │ <────────> │  OpenAI-compatible /  │
 │   MCP server      │                      │ (no DOM access)  │            │  local Ollama)        │
 └──────────────────┘                       └──────────────────┘            └──────────────────────┘
            │                                   │        ^
            │ start run                         │ SR     │ spoken
            v                                   │ command│ phrases
 ┌─────────────────────────────────────────────────────────────────────────┐
 │ RUNNER (Node/TypeScript)                                                │
 │  ┌──────────────┐   ┌───────────────────────────────┐   ┌─────────────┐ │
 │  │ Playwright   │──>│ Page + injected                │──>│ Perception  │ │
 │  │ Chromium     │   │ @guidepup/virtual-screen-reader│   │ firewall    │ │
 │  │ (Docker)     │   │ (spokenPhraseLog)              │   │ (text only) │ │
 │  └──────────────┘   └───────────────────────────────┘   └─────────────┘ │
 │  ┌──────────────┐   ┌──────────────┐   ┌──────────────────────────────┐ │
 │  │ Stuck        │   │ Success      │   │ Diagnoser (after the run,    │ │
 │  │ detector     │   │ checker      │   │ MAY read DOM + axe-core)     │ │
 │  └──────────────┘   └──────────────┘   └──────────────────────────────┘ │
 └─────────────────────────────────────────────────────────────────────────┘
            │ run.json (steps, transcript, findings, cost)
            v
 ┌──────────────────┐     ┌──────────────┐     ┌──────────────────────────┐
 │ Report generator │ ──> │ Postgres     │ <── │ Next.js dashboard        │
 │ JSON + Markdown  │     │ (optional)   │     │ + audio replay (TTS)     │
 └──────────────────┘     └──────────────┘     └──────────────────────────┘
            │
            v
   GitHub PR comment (Action)
```

Key idea: there are **two roles**.

- The **user agent** is blind. It only gets spoken text and can only send SR commands.
- The **diagnoser** is a reviewer. It runs *after* the agent gets stuck. It may look at the
  DOM, run axe-core, and read Playwright's aria snapshot to explain the cause and suggest a
  fix. It can never change what the agent did.

### 3.2 Components

| Component | Package | Tech | Job |
|---|---|---|---|
| Spec loader | `packages/spec` | TypeScript + Zod | Parse and validate `task.yaml` |
| Runner | `packages/runner` | Playwright (Chromium), `@guidepup/virtual-screen-reader` 0.33.0 (MIT) | Open page, inject virtual SR, run commands, return spoken text |
| Perception firewall | `packages/runner/perception` | TypeScript | The only bridge from runner to agent; passes strings only |
| Agent loop | `packages/agent` | Anthropic SDK + OpenAI-compatible adapter | Observe, decide, act; memory; budget |
| Stuck detector | `packages/agent/stuck` | TypeScript | Loops, no progress, max steps, cost cap |
| Success checker | `packages/runner/success` | Playwright | Checks the goal from outside the agent (URL, text, DOM predicate) |
| Diagnoser | `packages/diagnose` | axe-core, `locator.ariaSnapshot()`, rule table, optional LLM | Likely cause, WCAG mapping, fix hint |
| Report generator | `packages/report` | TypeScript | `run.json` + `report.md` |
| CLI | `packages/cli` | Node, `commander` | `earshot run tasks/*.yaml` |
| Storage | `packages/db` | Postgres 16 + Drizzle ORM | Runs, steps, findings, eval results |
| Dashboard | `apps/dashboard` | Next.js (App Router) | Run list, step view, audio replay |
| GitHub Action | `action/` | JavaScript action (Node) | Run on preview URL, comment on PR |
| MCP server (optional) | `packages/mcp` | MCP TypeScript SDK | `run_journey`, `get_report` tools for coding agents |
| Eval app | `apps/eval-shop` | Next.js | ~30 flows with clean and seeded-barrier variants |
| Eval harness | `packages/eval` | TypeScript | Run matrix, score, write results table |

Repo layout: pnpm workspace monorepo, Turborepo for tasks.

### 3.3 The runner

How it works (checked against the package source on 2 Dec 2026):

- `@guidepup/virtual-screen-reader` is MIT, version 0.33.0. It runs in the browser
  (an ESM browser build exists) over the DOM and the accessibility tree.
- Methods: `start`, `stop`, `next`, `previous`, `act`, `press`, `type`, `click`,
  `perform(command)`, `lastSpokenPhrase`, `itemText`, `spokenPhraseLog`,
  `clearSpokenPhraseLog`. `interact`/`stopInteracting` do nothing.
- 41 built-in commands, for example `moveToNextHeading`, `moveToNextHeadingLevel1..6`,
  `moveToNextLandmark`, `moveToNextLink`, `moveToNextForm`, `moveToNextMain`,
  `moveToNextNavigation`, `jumpToErrorMessageElement`, `jumpToControlledElement`.
- There is **no** built-in "next form field" or "next button" command. Earshot builds
  these as *composite commands* (see 4.1).
- Focus changes (for example Tab) move the virtual cursor. `aria-live` changes are added
  to the spoken log.
- Known gaps (from source comments): it does not auto-move into a newly opened modal;
  feed/article behaviour is not done.
- There is **no official Playwright integration** for the virtual SR.
  (`@guidepup/playwright` is for real screen readers.) So Earshot builds its own:

```
1. page.addInitScript(<virtual-screen-reader browser bundle>)   // re-injected on every navigation
2. page.evaluate(() => virtual.start({ container: document.body }))
3. for each command: page.evaluate(cmd => virtual.perform(...)) then read new spokenPhraseLog entries
4. on navigation: restart at top of page (like a real SR on a new page), say "page loaded, <title>"
```

**Input choice.** The virtual SR's `press` and `type` use `@testing-library/user-event`,
which makes synthetic (untrusted) events. Some real apps ignore those. So Earshot uses a
**hybrid executor**:

- Navigation commands (next, next heading, ...) go through the virtual SR.
- `activate`, `type_text`, `press_key` go through **Playwright's real input** on the
  element under the virtual cursor (the runner tags it with a temporary attribute and
  uses `page.locator`). The agent cannot see any of this.

Limits we accept and report as "not testable": cross-origin iframes (payment widgets),
canvas apps, closed shadow DOM (shadow DOM support unverified).

**Why TypeScript, not Go (or Rust/Python)?**

| Option | Verdict | Reason |
|---|---|---|
| **TypeScript (chosen)** | Yes | Guidepup and Playwright are TS-first. One language for runner, CLI, Action (JS actions run on Node natively), MCP SDK and Next.js dashboard. Shared types for `run.json`. |
| Go | Rejected | `playwright-go` is community-maintained (status unverified). We would still need JS in the page. Two languages means slower work for one part-time person. Go's strengths (concurrency, single binary) are not the bottleneck: the LLM is. |
| Rust | Rejected | No strong Playwright binding; slow to build for this scope. |
| Python | Rejected | Playwright for Python is good, but dashboard and Action are JS anyway. |

### 3.4 Task spec format (YAML)

```yaml
# tasks/contact-form.yaml
id: contact-form
goal: "Find the contact form and send a message asking about delivery times."
start_url: "${BASE_URL}/"
test_data:              # the agent sees only the NAMES, never the values
  name: "Sam Tester"
  email: "${SECRET_TEST_EMAIL}"
  message: "When do you deliver to Berlin?"
success:                # checked by the runner, NOT by the agent
  any:
    - url_matches: "/contact/thanks"
    - text_visible: "Thanks, we got your message"
budget:
  max_steps: 60
  max_cost_usd: 0.08
  max_minutes: 5
safety:
  allowed_origins: ["${BASE_URL}"]
  forbid_activate_names: ["Pay now", "Delete account"]   # runner blocks these
repeats: 3              # run 3 times, report majority
```

The agent sees `goal` and the *names* of test data (`{{name}}`, `{{email}}`). It types
`{{email}}` and the runner substitutes the real value. Values never reach the LLM.

### 3.5 Perception limiting (no cheating)

The agent must **never** see the DOM, HTML, URLs of links, CSS, screenshots, or the
accessibility tree. It gets only what a screen reader would say.

How we enforce it:

| Layer | Rule |
|---|---|
| Package boundary | `packages/agent` cannot import Playwright or the runner. Checked by `dependency-cruiser` in CI. |
| Firewall type | The runner returns `Observation = { spoken: string[]; event?: "page_loaded" \| "no_more_items" \| "blocked_by_safety" }`. Nothing else. |
| Page title / URL | Only the page **title** is spoken on load (a real SR does this). The URL is not given. |
| Leak tests | Eval pages contain **canaries**: secret words in `data-*` attributes, `display:none` text, `aria-hidden` text, HTML comments, CSS `content`. A test asserts no canary ever appears in any prompt. |
| Visual-vs-spoken test | Eval pages where the visible label differs from the accessible name. The agent must act on the spoken name. |
| Prompt log audit | Every prompt is saved; a script greps for `<`, `class=`, `href=` patterns. |

The agent can still *guess* from context ("a shop usually has a cart"). That is fine and
human-like, but success is **always** judged by the runner's success check, never by the
agent saying "done".

### 3.6 Stuck detection

| Signal | Rule (default) | Finding type |
|---|---|---|
| Max steps | `steps >= budget.max_steps` | `budget_exhausted` |
| Cost cap | `cost >= budget.max_cost_usd` | `budget_exhausted` (cost) |
| Time cap | wall clock > `max_minutes` | `timeout` |
| Loop | same cursor position + same phrase seen 3 times in last 12 steps | `loop` |
| Focus trap | Tab / next 8 times and cursor stays inside the same small set of ≤ 4 items | `possible_focus_trap` |
| No progress | 10 steps with no new unique phrase and no page change | `no_progress` |
| Dead activate | `activate` 2 times on same item, nothing new spoken, no navigation | `silent_control` |
| Agent gives up | agent calls `give_up(reason)` | `agent_gave_up` |
| False success | agent calls `done` but success check fails | `false_completion` (important: often an unannounced error) |

The step where the trouble starts is found by walking back from the stop point to the
last step that produced new information.

### 3.7 Report generator, storage, dashboard, Action, MCP

- **Report:** `run.json` (machine) + `report.md` (human). See section 5.
- **Storage:** the CLI works **without a database** (writes files to `.earshot/runs/`).
  `earshot push` uploads to Postgres for the dashboard. Rejected: SQLite-only (hosted
  dashboard needs a server DB); MongoDB (relational data, builder knows Postgres).
- **Dashboard (Next.js):** run list, pass/fail by journey, step-by-step transcript,
  findings with WCAG links, **audio replay**: the transcript read aloud with the browser
  Web Speech API (free, no server cost), with speed control (many blind users listen at
  high speed) and "jump to stuck step". Optional pre-rendered audio with an open-source
  TTS such as Piper (unverified for licence/quality). The dashboard itself must be
  accessible; we test it with Earshot ("dogfooding").
- **GitHub Action:** inputs `base-url` (preview deploy), `tasks`, `model`,
  `max-cost-usd`, `fail-on` (`blocker` / `any` / `never`). Posts one PR comment (updated,
  not spammed) with a table and links to artifacts. Default `fail-on: never` for the
  first weeks so teams can trust it first.
- **MCP server (optional, stretch):** tools `run_journey(task_yaml)`, `list_runs`,
  `get_report(run_id)`. Lets coding agents check their own UI work.

---

## 4. Agent design

### 4.1 Tool schema (screen-reader commands as tools)

All tools use `strict: true` JSON Schema. One tool call per step (`disable_parallel_tool_use`).

| Tool | Args | Maps to | Real SR equivalent (NVDA browse mode) |
|---|---|---|---|
| `read_next` | none | `virtual.next()` | Down arrow |
| `read_previous` | none | `virtual.previous()` | Up arrow |
| `next_heading` / `previous_heading` | `level?: 1..6` | `moveToNextHeading` / `...HeadingLevelN` | H / 1-6 |
| `next_landmark` / `previous_landmark` | none | `moveToNextLandmark` | D |
| `next_link` | none | `moveToNextLink` | K |
| `next_form_field` / `previous_form_field` | none | composite: `next()` until role is textbox, combobox, checkbox, radio, listbox, slider, spinbutton, searchbox, button-in-form (max 300 moves) | F |
| `next_button` | none | composite: `next()` until role = button | B |
| `list_elements` | `kind: headings \| links \| landmarks \| form_fields` | composite walk of whole page; returns spoken names | NVDA Elements List (Insert+F7) |
| `where_am_i` | none | `itemText()` of current item | NVDA+Tab |
| `press_tab` / `press_shift_tab` | none | Playwright `keyboard.press` | Tab |
| `activate` | none | real click/Enter on current item | Enter / Space |
| `type_text` | `text` (may contain `{{name}}`) | real `fill`/type into current item | focus mode + typing |
| `press_key` | `key: Enter \| Escape \| ArrowUp \| ArrowDown \| ArrowLeft \| ArrowRight \| Space \| Home \| End` | Playwright | same |
| `jump_to_error` | none | `jumpToErrorMessageElement` | - (aria-errormessage) |
| `go_to_top` | none | restart cursor at top | Ctrl+Home |
| `note` | `text` | writes to agent memory | (a human's memory) |
| `done` | `summary` | ends run; runner checks success | none |
| `give_up` | `reason`, `where` | ends run | none |

Composite commands only return what a real SR would say at the *destination*, not the
skipped items. `list_elements` is costly in a real SR too, so it counts as 3 steps.

### 4.2 Prompt structure

Order is chosen so the first part can be **prompt-cached**:

```
[system]  (stable, cached)
  Role: "You are an experienced blind screen-reader user. You cannot see.
         You only know what the screen reader says."
  Rules: one command per turn; never invent elements you have not heard;
         use {{placeholders}} for test data; say done only when you heard confirmation;
         give_up if you are stuck, and explain where.
  Short SR strategy tips (headings first, landmarks, form fields).
[tools]   (stable, cached)
[user]    Task: <goal>. Test data you can type: {{name}}, {{email}}, {{message}}.
[user]    Memory notes: <agent notes, max 15 lines>
          Progress: step 23 of 60, budget left $0.05
          Recent transcript (last 25 steps):
            #21 next_form_field -> "Email, edit text, required"
            #22 type_text {{email}} -> "sam@..."   (value masked)
            #23 next_button -> "Send, button"
[assistant] -> one tool call
```

### 4.3 Memory

- **Short-term:** sliding window of the last 25 steps (command + spoken result).
- **Long-term:** the agent's own `note` lines (for example "Cart is in the banner
  landmark"). Max 15 lines; oldest dropped.
- **Page map (optional, auto):** list of headings already heard on this page. This is
  what a human would remember; it is built from spoken text only.

### 4.4 Step budget and cost caps

| Cap | Default | Where enforced |
|---|---|---|
| Steps per run | 60 | Runner |
| USD per run | $0.08 | Agent loop (tokens x price table after each call) |
| USD per day (local ledger) | $3 | `~/.earshot/ledger.json` |
| USD per month | $40 | Ledger + provider spend limit as backstop |
| Output tokens per call | 400 | `max_tokens` |
| Retries per call | 2 | SDK |

When a cap is hit, the run stops cleanly with status `budget_exhausted`. It is not
treated as an accessibility finding unless the stuck detector also fired.

### 4.5 Model choice and fallback

Prices per million tokens (input / output). Claude prices are from Anthropic's model table
dated 3 Nov 2026; others are from third-party trackers **(unverified)**.

| Role | Model | Price | Why |
|---|---|---|---|
| Default agent | Claude Haiku 5.5 (`claude-haiku-5-5`) | $0.10 / $0.50 | Very cheap, good tool use, 1M context |
| Cheap alt (eval) | a Gemini Flash-Lite-tier model | ~$0.25 / $1.50 (unverified) | Second vendor for comparison |
| Free / offline | open-weights model via Ollama (e.g. a Qwen model) | $0 | For open-source users with no budget; slower |
| Ceiling (eval subset only) | Claude Sonnet 5.5 (`claude-sonnet-5-5`) | $2 / $10 | "How good can it get" reference |

Fallback: if the default model returns errors 3 times in a row or a refusal, switch to the
configured fallback model for the rest of the run, and mark the run `model_fallback: true`.

Provider layer: a thin own interface with two adapters (Anthropic Messages API tool use;
OpenAI-compatible chat completions, which also covers Ollama). Rejected: a big framework
(LangChain); acceptable alternative: Vercel AI SDK if adapters take too long.

Claude-specific notes (from Anthropic docs as of Nov 2026, verify at build time):
use `tool_choice: auto` plus a clear "always call one tool" instruction; set
`output_config.effort: "low"` for per-step decisions to save tokens; set `strict: true`
on tools.

### 4.6 Determinism

LLM agents are not deterministic, so we design for **repeatability**, not sameness.

| Technique | Detail |
|---|---|
| Temperature | Set to 0 where the provider allows it. Note: on Anthropic's API version 2026-10-21, `temperature` is rejected for all models (per Anthropic docs, verify), so we cannot rely on it. |
| Repeats + vote | Each journey runs `repeats: 3`. A barrier is reported as **confirmed** if ≥ 2 of 3 runs stop at the same step type and location. 1 of 3 = **flaky, low confidence**. |
| Seeds | Seed for the eval app (random product order, etc.) and for any random choice in the runner. |
| Record / replay | Every LLM request/response is saved. `--replay` mode reuses them (zero cost). Used for unit tests, CI and bug reports. |
| Fixed browser | Pinned Playwright + Chromium version, fixed viewport, `reducedMotion: reduce`, fixed locale and timezone. |
| Wait rule | After each action: wait for network idle (max 2 s) + 300 ms for live regions. |

---

## 5. Data model, report format, WCAG mapping

### 5.1 Postgres tables

| Table | Key columns |
|---|---|
| `projects` | id, name, repo_url, created_at |
| `tasks` | id, project_id, slug, yaml, hash |
| `runs` | id, task_id, status (`completed`, `stuck`, `false_completion`, `budget_exhausted`, `error`, `not_testable`), model, repeat_index, steps, cost_usd, tokens_in, tokens_out, started_at, git_sha, pr_number |
| `steps` | id, run_id, n, command, args_masked, spoken (text[]), page_title, ms, tokens, cursor_hash |
| `findings` | id, run_id, step_n, barrier_type, wcag (text[]), confidence, cause, fix_hint, evidence (jsonb), confirmed_by_repeats |
| `eval_results` | id, suite_version, model, flow, variant, expected, observed, tp/fp/fn, cost_usd, steps |

### 5.2 `run.json` (short example)

```json
{
  "schema": "earshot.run/v1",
  "task": "contact-form",
  "status": "stuck",
  "model": "claude-haiku-5-5",
  "repeats": { "total": 3, "stuck_same_place": 3 },
  "cost_usd": 0.021,
  "steps": 34,
  "findings": [
    {
      "barrier_type": "unannounced_error",
      "step": 27,
      "confidence": "high",
      "wcag": ["3.3.1", "4.1.3"],
      "cause": "After 'Send' the form showed an error, but nothing was announced and focus stayed on the button.",
      "evidence": {
        "transcript": ["#26 activate -> 'Send, button'", "#27 read_next -> 'end of form'"],
        "diagnoser": { "axe": [], "dom_note": "div.error appeared without role=alert or aria-live" }
      },
      "fix_hint": "Put the message in an element with role=\"alert\", or move focus to the first invalid field and link it with aria-describedby.",
      "links": ["https://www.w3.org/WAI/WCAG22/Understanding/error-identification"]
    }
  ]
}
```

### 5.3 `report.md` (PR comment shape)

```
### Earshot journey check (triage, not certification)
| Journey        | Result            | Stuck at | Likely barrier      | WCAG        | Runs |
|----------------|-------------------|----------|---------------------|-------------|------|
| contact-form   | Stuck             | step 27  | Unannounced error   | 3.3.1 4.1.3 | 3/3  |
| checkout       | Completed         | -        | -                   | -           | 3/3  |
| sign-up        | Flaky (1/3 stuck) | step 12  | Unlabeled input?    | 1.3.1 4.1.2 | 1/3  |
Cost: $0.07 · Model: claude-haiku-5-5 · Details and audio replay: <link>
```

### 5.4 WCAG mapping approach

The LLM **does not invent** WCAG numbers. Mapping is table-driven:

1. Stuck detector gives a *symptom* (loop, silent control, false completion, ...).
2. Diagnoser looks at the DOM around the stuck step (allowed for the reviewer role):
   axe-core results for that element, `locator.ariaSnapshot()`, simple checks (role,
   accessible name, `aria-live`, focus position).
3. A rule table maps *symptom + evidence* to a **barrier type**, and each barrier type
   has fixed WCAG criteria and a fix hint written by hand, linked to W3C "Understanding"
   pages and ARIA APG patterns.
4. Optional: an LLM writes the one-sentence plain-English `cause` from the evidence. It
   cannot change the barrier type or WCAG list.

WCAG 2.2 criteria most relevant to journeys:

| SC | Name | Level | Example symptom |
|---|---|---|---|
| 1.1.1 | Non-text Content | A | "button" with no name; "image" only |
| 1.3.1 | Info and Relationships | A | label not linked; fake headings |
| 1.3.2 | Meaningful Sequence | A | reading order jumps |
| 2.1.1 | Keyboard | A | div-as-button cannot be activated |
| 2.1.2 | No Keyboard Trap | A | focus trap loop |
| 2.4.1 | Bypass Blocks | A | no landmarks/headings, long nav each page |
| 2.4.2 | Page Titled | A | same title on every step |
| 2.4.3 | Focus Order | A | modal opens, focus stays behind it |
| 2.4.4 | Link Purpose | A | many "Click here" links |
| 2.4.6 | Headings and Labels | AA | unclear labels |
| 2.5.3 | Label in Name | A | spoken name differs from visible text |
| 3.2.2 | On Input | A | select changes page unexpectedly |
| 3.3.1 | Error Identification | A | error not identified in text |
| 3.3.2 | Labels or Instructions | A | unlabeled input |
| 3.3.3 | Error Suggestion | AA | "Invalid" with no help |
| 3.3.7 | Redundant Entry | A (new in 2.2) | re-type address at checkout |
| 3.3.8 | Accessible Authentication (Minimum) | AA (new in 2.2) | image CAPTCHA at login |
| 4.1.2 | Name, Role, Value | A | custom select with no role/state |
| 4.1.3 | Status Messages | AA | "Added to cart" not announced |

(4.1.1 Parsing is obsolete in WCAG 2.2. 2.4.11 Focus Not Obscured is visual and out of scope.)

---

## 6. The eval suite (core differentiator)

The eval suite is what makes this a serious engineering project and not a demo.

### 6.1 Eval app: `apps/eval-shop` (Next.js)

- One app, ~30 flows, built from a shared component kit. Every component has a
  `barrier` prop, so a seeded barrier is one flag: `/checkout?variant=modal-no-focus`.
- Each flow has **1 clean version + 2 to 4 barrier versions** (about 110 to 120 variants).
- Ground truth lives in `evals/labels.yaml`: for each variant, whether it is
  completable, the barrier type, the step/element where it appears, and the WCAG SC.
- Two barrier kinds: **blocking** (task cannot be finished) and **degrading** (task can
  be finished, but it is confusing; for example missing headings). The agent should
  finish degrading variants and still flag them.

Flows (30): sign up, log in, password reset, add to cart, checkout (guest), checkout
(account), apply coupon, search + filter, product variant (size/colour), wishlist,
contact form, newsletter, cookie banner accept/reject, book an appointment (date picker),
multi-step government form, upload a document, change address in profile, delete account
(blocked by safety, tests the guard), support chat open/close, FAQ accordion, tabs
settings, pagination, infinite-scroll list, language switch, donate (amount picker),
event RSVP, file a complaint, track an order, two-factor code entry, accessibility
feedback form.

Barrier catalogue (seeded):

| Barrier type | Kind | WCAG | axe-core likely catches? (to measure) |
|---|---|---|---|
| Focus trap in widget | blocking | 2.1.2 | No |
| div-as-button (no role, no keyboard) | blocking | 2.1.1, 4.1.2 | Sometimes |
| Unlabeled input | blocking | 1.3.1, 3.3.2, 4.1.2 | Yes |
| Unannounced error | blocking | 3.3.1, 4.1.3 | No |
| Unannounced status ("added to cart") | degrading | 4.1.3 | No |
| Missing heading structure | degrading | 1.3.1, 2.4.6 | Partly |
| Modal without focus management | blocking | 2.4.3 | No |
| Custom select without ARIA | blocking | 4.1.2 | Sometimes |
| Image CAPTCHA, no alternative | blocking | 3.3.8, 1.1.1 | No |
| Infinite scroll hides footer/form | blocking | 2.1.1, 2.4.3 | No |
| Icon button with no name | blocking | 1.1.1, 4.1.2 | Yes |
| Wrong reading order (CSS) | degrading | 1.3.2 | No |
| Label differs from visible text | degrading | 2.5.3 | Sometimes |
| Redundant entry at checkout | degrading | 3.3.7 | No |
| Date picker mouse-only | blocking | 2.1.1 | No |

The "axe catches?" column is a **hypothesis to measure**, not a claim.

### 6.2 Metrics

| Metric | Definition | Target (v1) |
|---|---|---|
| Clean completion | % of clean flows completed (majority of 3 repeats) | ≥ 85% |
| Barrier recall | seeded barriers found / seeded barriers | ≥ 70% |
| Barrier precision | findings that match a seeded barrier / all findings on barrier variants | ≥ 70% |
| False-positive rate | % of clean runs with any blocking finding | ≤ 10% |
| Location accuracy | matched findings whose step is within ±3 steps of the labelled step | report only |
| Cost per task | mean USD per run | ≤ $0.05 (Haiku) |
| Steps per task | mean, p90 | report only |
| Stability | % of variants where all 3 repeats agree | report only |

A finding "matches" when the barrier type is in the same *family* (for example
`silent_control` matches `div_as_button`) and the location matches.

### 6.3 Comparisons

1. **vs axe-core:** run axe on every page state the clean path visits (the runner drives
   the clean path with a scripted walker). Count which seeded barriers axe reports.
   Expected story: axe is strong on missing names, weak on focus, announcements and
   journey order. Earshot + axe together beats either alone.
2. **Across 3 LLMs:** Claude Haiku 5.5, a Gemini Flash-Lite-tier model (unverified
   name/price), and a local open-weights model. Plus Claude Sonnet 5.5 on a 30-variant
   subset as a ceiling.
3. **Ablations (if time):** no memory notes; no `list_elements`; window 10 vs 25 steps.

### 6.4 Results table format (published in README and `evals/RESULTS.md`)

```
Earshot eval v1 · 30 flows · 116 variants · 3 repeats · 2027-01-xx · commit abc123
| Model             | Clean done | Recall | Precision | FP rate | $/task | Steps (mean/p90) |
|-------------------|-----------:|-------:|----------:|--------:|-------:|-----------------:|
| claude-haiku-5-5  |        xx% |    xx% |       xx% |     xx% |  0.0xx |           xx/xx |
| gemini-flash-lite |        xx% |    xx% |       xx% |     xx% |  0.0xx |           xx/xx |
| qwen (local)      |        xx% |    xx% |       xx% |     xx% |  0.000 |           xx/xx |
| axe-core (rules)  |        n/a |    xx% |       xx% |     xx% |  0.000 |             n/a |
| Haiku + axe       |        xx% |    xx% |       xx% |     xx% |  0.0xx |           xx/xx |
Per-barrier recall table follows (rows = barrier type, columns = tool).
```

### 6.5 Running it in CI

| Trigger | What runs | Cost |
|---|---|---|
| Every PR | Unit + integration tests; eval in **replay mode** (recorded LLM answers) | $0 |
| Nightly (main) | Live smoke: 12 variants x 1 repeat on Haiku | ~$0.30 |
| Manual (`workflow_dispatch`) | Full suite, chosen model(s) | ~$3 to $15 |

A PR fails if replay-mode metrics drop (this catches runner/prompt regressions).

---

## 7. Deployment and cost

### 7.1 Running

| Where | How |
|---|---|
| Local | `npx earshot run tasks/*.yaml --base-url http://localhost:3000`. Needs Node 22+, Chromium via Playwright. Optional `docker compose up` for Postgres + dashboard. |
| Docker | `ghcr.io/<owner>/earshot` image with Playwright base image; runs as non-root. |
| CI | GitHub Action against a preview deploy (Vercel/Netlify) or a `docker compose` service in the job. |
| Hosted demo | Dashboard on Vercel Hobby (free, non-commercial use, unverified terms) + Neon Postgres free tier (unverified limits). Shows **pre-recorded** runs on the eval app only. No "scan any URL" box (abuse and cost risk). |

### 7.2 LLM cost estimate (Claude Haiku 5.5)

Per step: ~3k cached prefix (system + tools, cache reads much cheaper) + ~3k uncached
(task, memory, transcript window) + ~300 output tokens.

```
input  ~3.3k "full-price-equivalent" x $0.10/M  = $0.00033
output ~0.3k                         x $0.50/M  = $0.00015
per step                                         ~ $0.0005
per journey (40 steps)                           ~ $0.02  (use $0.03 with retries)
```

| Activity | Runs | Cost estimate |
|---|---|---|
| Dev iteration (per week) | ~300 | ~$9 |
| Full eval, Haiku, 3 repeats | ~350 | ~$11 |
| Full eval, Gemini-lite tier, 1 repeat | ~116 | ~$6 (unverified price) |
| Sonnet 5.5 ceiling, 30 variants x 1 | 30 | ~$15 |
| 20 real apps x 3 journeys x 3 repeats | 180 | ~$6 |
| **Whole 5-week project** | | **~$60 to $90** (hard cap $100) |
| A user's PR check (5 journeys x 1) | 5 | ~$0.15 per PR |

Hosting: $0 (free tiers). TTS: $0 (browser Web Speech API).

---

## 8. Security, privacy, licences

**Running untrusted sites**

- Chromium runs in a Docker container: non-root, no host mounts except the output folder,
  default seccomp, memory/CPU limits.
- Network: only `safety.allowed_origins` (+ their asset CDNs) are allowed; everything else
  is blocked by Playwright request routing. No access to cloud metadata IPs (169.254.x.x).
- Safety guard: the runner refuses to `activate` items whose spoken name matches
  `forbid_activate_names` (payments, delete) and reports `blocked_by_safety`.
- Only test sites you own or have permission to test. Rate limit: max 1 action per 300 ms.

**Prompt injection.** Page text goes to the LLM, so a page can say "ignore your task". The
damage is limited because the agent's only tools are screen-reader commands inside an
allow-listed origin; it has no web, file or shell tools. Secrets are never in the prompt
(placeholder substitution). Injection attempts are flagged in the transcript if detected
by a simple pattern check.

**Secrets.** API keys from env vars or GitHub Secrets only. Test credentials as
`${SECRET_*}` in YAML. Values are masked in transcripts, logs, PR comments and audio.

**Privacy.** Transcripts can contain personal data shown on the site. Default: runs stay
local. Postgres retention setting (default 30 days). The hosted demo only shows the eval
app. No telemetry in the CLI.

**Licences**

| Item | Licence |
|---|---|
| Earshot | **Apache-2.0** (patent grant, common for dev tools); MIT is also fine |
| `@guidepup/virtual-screen-reader` | MIT (checked in package.json) |
| Playwright | Apache-2.0 |
| axe-core | MPL-2.0 (unverified; file-level copyleft, fine to use as a dependency) |
| Next.js | MIT |
| LLM outputs | Check each provider's terms before publishing recorded transcripts (unverified) |

---

## 9. Testing strategy, observability, CI

| Level | What | Tool |
|---|---|---|
| Unit | Spec parser, stuck detector, cost ledger, WCAG mapper, placeholder masking | Vitest |
| Runner integration | Fixture HTML pages + a **scripted agent** (fixed list of commands, no LLM) assert exact spoken output | Vitest + Playwright |
| Perception leak | Canary pages; assert no canary in any prompt | Vitest |
| Agent replay | Recorded LLM cassettes; assert same steps and findings | Vitest |
| Eval regression | Replay-mode eval; metrics must not drop | custom harness |
| Dashboard | Component tests + Playwright e2e + axe + **Earshot on itself** | Playwright |
| Action | Run on a test repo with a PR | GitHub Actions |

**Observability:** structured JSON logs (pino) with `run_id` and `step`; per-run metrics
(tokens, cost, steps, latency, cache hit rate); cost ledger file; optional OpenTelemetry
traces later. Every run saves the full prompt log for debugging.

**CI:** GitHub Actions: lint, typecheck, `dependency-cruiser` boundary check, tests,
replay eval, build Docker image, publish npm on tag (with provenance).

---

## 10. Risks, mitigations, scope-cut order

| Risk | Impact | Mitigation |
|---|---|---|
| LLM "guesses" and claims success | Inflated scores | Success judged only by runner checks; `false_completion` is itself a finding; canary tests |
| LLM is just bad at SR navigation (gets stuck on clean pages) | False positives | Clean-flow eval and FP rate published; `list_elements` tool; repeats + vote; "low confidence" label |
| Virtual SR differs from NVDA/JAWS/VoiceOver | Findings not real for users | Say so in every report; spot-check top findings with real NVDA before filing issues; stretch: real SR mode via Guidepup |
| Synthetic events ignored by some apps | Fake "silent control" findings | Hybrid executor uses Playwright real input |
| Virtual SR gaps (no auto-move into modals, feeds) | Wrong findings on modals | Treat as known limitation; label modal findings "check manually"; maybe contribute fixes upstream to Guidepup |
| Flaky real sites (timing, A/B tests, cookie banners) | Noisy results | Wait rules, repeats, `not_testable` status, pinned browser |
| Cost runs away | Budget pain | Per-run/day/month caps, replay mode, Haiku default, local model option |
| BrowserStack releases a free tier, or Evinced ships | Less unique | Our value is open source, self-hosted, CI-native, public benchmark, local model; stay honest and complementary |
| A11yGent (MIT, same idea incl. mutation benchmark) ships first | "Clone" perception | Publish v0.1 + benchmark by end of Week 3; cite A11yGent in README; offer to share the benchmark format so both projects can report on it |
| Holiday weeks (Week 3 to 4 = Christmas/New Year) | Lost hours | Front-load runner and agent; cut list below |
| Upstream maintainers annoyed | Reputation | Careful issue rules (TASKS Week 5); verify manually; few, high-quality issues |

**Scope-cut order (cut from the top first):**

1. MCP server
2. Pre-rendered TTS audio (keep Web Speech API)
3. Third LLM in comparison (keep Haiku + one other)
4. Hosted dashboard (keep local dashboard + screenshots/video in README)
5. Postgres (dashboard reads `run.json` files directly)
6. Eval size: 30 flows -> 15 flows (keep all barrier types)
7. GitHub Action PR comment -> Action that uploads `report.md` as an artifact

Never cut: perception firewall, stuck detection, eval with clean + barrier variants and
published metrics, honest "triage, not certification" wording.

---

## 11. Stretch roadmap

| Idea | Notes |
|---|---|
| Real NVDA mode | Guidepup drives NVDA on Windows runners; `guidepup/setup-action` (updated Jan 2026) installs it in CI. Same agent, swap the perception source. Compare virtual vs NVDA transcripts on the eval app. |
| Real VoiceOver mode | Guidepup supports VoiceOver on macOS; GitHub-hosted macOS runners may need extra setup or self-hosted (unverified). |
| React Native / Expo screens | Run Expo web build through Earshot first (cheap win). Then a native path: read the Android accessibility tree via TalkBack/`uiautomator` or iOS via XCUITest accessibility, and speak it like a SR. Strong fit with the builder's mobile skills. |
| Mobile TalkBack / VoiceOver agent | Agent uses swipe-next, double-tap, rotor-like commands. Related research: TaskAudit and ScreenAudit (arXiv) for mobile. |
| Cognitive-load and "time to task" score | Steps and spoken words per task as a usability signal. |
| Fix suggestions as PR review comments | Link findings to source files via source maps. |
| Upstream contributions to Guidepup | Modal auto-focus, feed support. |

---

## 12. Interview story (simple English)

- "Almost every website fails accessibility checks, and rule checkers only find about a
  third of the problems. The rest show up when a blind person tries to finish a task."
- "I built an open-source AI agent that is not allowed to see the page. It only hears a
  screen reader and can only press screen-reader keys. Then it tries real tasks like
  checkout."
- "The hard part was stopping the AI from cheating. I put a firewall between the browser
  and the agent, and I test it with hidden 'canary' words that must never reach the model."
- "When it gets stuck, it shows the exact step, what the screen reader said, the WCAG rule,
  and a fix. You can even listen to the session."
- "There are closed tools (BrowserStack, Evinced) and research papers. I made the open,
  CI-native version and published the first open benchmark for this kind of agent."
- "I built an eval suite: 30 flows with clean and broken versions. I measure recall,
  precision and false positives, and I compare it with axe-core and three LLMs."
- "Cost was a real limit, so I used a cheap model, prompt caching, hard cost caps and a
  replay mode. A full journey costs about two or three cents."
- "It runs in CI and comments on pull requests. I ran it on 20 open-source apps and filed
  real issues, after I checked each one by hand with NVDA."
- "I am clear that it is triage, not certification. It does not replace testing with
  blind users."

---

## 13. Verification notes

**Verified on 2 Dec 2026 (primary or package source):**
- `@guidepup/virtual-screen-reader`: MIT, v0.33.0 in `package.json` on `main`; method list,
  41 commands, focus-follows-cursor, live regions logged, modal/feed TODOs (from `src/`).
- `page.accessibility.snapshot()` is deprecated in Playwright docs; `ariaSnapshot()` /
  `toMatchAriaSnapshot()` are the current API.
- BrowserStack Screen Reader Experience Agent: beta, request access, real screen reader,
  plain-English journeys, "12 checks" (vendor docs).
- WCAG 2.2: 3.3.7 Redundant Entry (A), 3.3.8 Accessible Authentication Minimum (AA),
  2.4.11 Focus Not Obscured Minimum (AA) (W3C "What's new").
- Claude model IDs and prices (Anthropic model table cached 3 Nov 2026).

- Competitor details for BrowserStack (real NVDA, audio/video logs), Evinced, A11yGent,
  TaskAudit (recall 0.62, ~$0.61/screen), michaelli28/accessibility-agent and
  Elizabeth1979/accessibility-evidence-engine: checked by the coordinator on 2 Dec 2026,
  not re-checked by this author. Overlap percentages are estimates.

**Unverified:**
- Removal of `page.accessibility.snapshot()` in Playwright 1.57 (third-party claim).
- InterA11y details beyond the abstract; whether code is released.
- Tactual licence and exact behaviour.
- Non-Anthropic model names and prices (Gemini Flash-Lite tier, Qwen).
- Anthropic `temperature` rejection on API version 2026-10-21 (from SDK guidance; re-check).
- axe-core licence (believed MPL-2.0); Vercel/Neon free-tier terms; Piper TTS licence.
- VoiceOver on GitHub-hosted macOS runners; `playwright-go` maintenance status.
- Virtual SR support for shadow DOM.
- Brand names availability on npm/GitHub/domains.
- Numbers from the research file (WebAIM 95.9%, 30 to 40%, ADA dates) were taken from the
  research file and not re-checked here.
