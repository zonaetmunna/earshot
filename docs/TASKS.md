# Tasks: Earshot (screen-reader journey agent)

Time: about 1.5 to 2 h on weekdays + longer weekend sessions, so about **15 to 18 h per
week**. Each task is 1 to 3 hours. Dates assume a start on Thu 3 Dec 2026.

Budget rule: **$0. No paid API, no credit card.** See `ZERO-COST.md`. Develop with a local
Ollama model; run benchmarks on free API tiers (Gemini free tier, GitHub Models, Groq);
replay mode (response cache) is required.

Big milestone: **public v0.1 + first benchmark results by the end of Week 3** (a similar
open project, A11yGent, plans the same idea; ship first, ship evidence).

| Week | Dates | Theme | Hours |
|---|---|---|---|
| 0 | 3 to 6 Dec | Setup | ~6 |
| 1 | 7 to 13 Dec | Runner + virtual screen reader + YAML | ~16 |
| 2 | 14 to 20 Dec | Agent loop, stuck detection, reports, cost caps, eval app start | ~17 |
| 3 | 21 to 27 Dec | Eval suite + **v0.1 release + benchmark** (holiday week: plan for less time) | ~15 |
| 4 | 28 Dec to 3 Jan | Postgres, dashboard + audio replay, GitHub Action | ~16 |
| 5 | 4 to 10 Jan | 20 real open-source apps, upstream issues, launch | ~17 |

---

## Week 0: setup (3 to 6 Dec)

- [ ] Pick the name (Earshot / Hearpath / Spoken Route); check npm, GitHub and a domain (1 h)
- [ ] Create pnpm + Turborepo monorepo skeleton: `packages/{spec,runner,agent,diagnose,report,cli,db,eval}`, `apps/{dashboard,eval-shop}`, `action/`; TypeScript strict, ESLint, Prettier, Vitest (2 h)
- [ ] Add LICENSE (Apache-2.0), CODE_OF_CONDUCT, CONTRIBUTING stub, README draft (1 h)
- [ ] GitHub Actions CI: lint, typecheck, test; add `dependency-cruiser` rule "agent must not import runner/playwright" (1 h)
- [ ] Set provider spend limit in the Anthropic console (and any other provider); create `.env.example` (0.5 h)
- [ ] Spike: load `@guidepup/virtual-screen-reader` browser bundle into a Playwright page and print `spokenPhraseLog()` for a simple HTML page (1.5 h)

**MVP done (Week 0):** repo builds in CI; spike prints spoken phrases from a real page in Chromium.

---

## Week 1: runner + virtual screen reader + YAML (7 to 13 Dec)

- [ ] Runner: `openPage(url)`, inject virtual SR with `addInitScript`, re-start on every navigation, speak "page loaded, <title>" (2 h)
- [ ] Runner: wrap navigation commands (`next`, `previous`, heading/landmark/link/form commands) and return only new spoken phrases (2 h)
- [ ] Composite commands: `next_form_field`, `previous_form_field`, `next_button`, `list_elements(kind)` (3 h)
- [ ] Hybrid executor: `activate`, `type_text`, `press_key`, `press_tab` with Playwright real input on the element under the virtual cursor (2.5 h)
- [ ] Perception firewall: `Observation` type (strings only), placeholder substitution `{{email}}`, value masking in logs (1.5 h)
- [ ] Task spec: Zod schema for YAML (goal, start_url, test_data, success, budget, safety, repeats) + `${ENV}` expansion (1.5 h)
- [ ] Success checker: `url_matches`, `text_visible`, `selector_exists` (runner side only) (1 h)
- [ ] Safety guard: `allowed_origins` request routing + `forbid_activate_names` (1 h)
- [ ] Fixture pages (5 small HTML pages) + **scripted agent** integration tests that assert exact spoken output (2 h)

**MVP done (Week 1):** `earshot run task.yaml --script steps.txt` drives a fixture form to success using only SR commands, with no LLM, and tests pass in CI.

---

## Week 2: agent loop, stuck detection, reports, cost caps (14 to 20 Dec)

- [ ] LLM provider interface + Anthropic adapter (tool use, `strict` tools, one tool call per turn, usage tokens) (2.5 h)
- [ ] OpenAI-compatible adapter (works with Ollama for a local model) (1.5 h)
- [ ] Tool schema for all SR commands + `note`, `done`, `give_up` (1.5 h)
- [ ] Prompt builder: cached system + tools prefix, task, memory, sliding transcript window, progress line (2 h)
- [ ] Request/token ledger per provider (free-tier limits), response cache, stop cleanly with `budget_exhausted` (1.5 h)
- [ ] Record / replay of every LLM call (cassettes) + `--replay` flag (2 h)
- [ ] Stuck detector: max steps, loop, focus trap, no progress, silent control, false completion (2.5 h)
- [ ] Perception leak tests with canary words (hidden text, `data-*`, `aria-hidden`, comments) (1 h)
- [ ] Report v1: `run.json` + `report.md` (table, transcript excerpt around the stuck step) (1.5 h)
- [ ] Repeats + majority vote (`repeats: 3`, confirmed vs flaky) (1 h)
- [ ] Start eval app: Next.js `apps/eval-shop` with the shared component kit and the `barrier` prop pattern; first 3 flows (2.5 h)

**MVP done (Week 2):** `earshot run tasks/contact.yaml` with a free-tier model (or the local model) completes a clean fixture flow and reports "stuck" with the right step on a broken one; one run costs under $0.05; replay mode runs in CI at $0.

---

## Week 3: eval suite + v0.1 release (21 to 27 Dec, holiday week)

Plan for fewer hours. If time is short, cut to 15 flows (all barrier types still covered).

- [ ] Eval app: flows 4 to 15 (clean versions) (3 h)
- [ ] Barrier kit: focus trap, div-as-button, unlabeled input, unannounced error, unannounced status, missing headings, modal without focus, custom select, icon button no name, image CAPTCHA (3 h)
- [ ] Ground truth `evals/labels.yaml` + matching rules (barrier family + step window) (1.5 h)
- [ ] Diagnoser v1: axe-core + `ariaSnapshot()` around the stuck step, rule table to barrier type, WCAG list, fix hints (2.5 h)
- [ ] Eval harness: run matrix (variants x models x repeats), compute completion, recall, precision, FP rate, cost, steps; write `evals/RESULTS.md` (2.5 h)
- [ ] axe-core baseline on every visited state of each variant (1 h)
- [ ] Run the benchmark: 2 free-tier API models + the local model (respect rate limits; cached replays cost nothing) (1 h + run time)
- [ ] **Release v0.1:** npm publish CLI (with provenance), GitHub release, README with results table, "triage, not certification" note, competitor section citing BrowserStack, Evinced, A11yGent, TaskAudit (1.5 h)

**MVP done (Week 3):** anyone can `npx earshot run` on their site; the benchmark (≥ 15 flows, clean + barrier variants) and a first results table are public and reproducible with one command.

---

## Week 4: storage, dashboard, GitHub Action (28 Dec to 3 Jan)

- [ ] Postgres schema with Drizzle (projects, tasks, runs, steps, findings, eval_results) + `docker compose` (2 h)
- [ ] `earshot push` uploads `run.json` to Postgres (1 h)
- [ ] Dashboard: run list + journey status table (2 h)
- [ ] Dashboard: step view with transcript, findings, WCAG links, fix hints (2.5 h)
- [ ] Audio replay with Web Speech API: play/pause, speed control, "jump to stuck step", keyboard shortcuts (2 h)
- [ ] Check the dashboard with axe + Earshot itself; fix what it finds (1 h)
- [ ] GitHub Action: inputs (`base-url`, `tasks`, `model`, `max-cost-usd`, `fail-on`), upload artifacts, one sticky PR comment (updated, not repeated) (3 h)
- [ ] Test the Action on a demo repo with a PR that adds a barrier (1 h)
- [ ] Eval: add flows 16 to 30 if Week 3 was cut; run second model (Gemini Flash-Lite tier or similar) x 1 repeat; Sonnet 5.5 on 30-variant subset (2 h)

**MVP done (Week 4):** a PR on the demo repo gets an Earshot comment with a table and a link; the dashboard replays a session aloud; the results table has at least 2 LLMs + axe-core.

---

## Week 5: real open-source apps, upstream issues, launch (4 to 10 Jan)

Rules for working with maintainers (read before filing anything):

- Run only against a **local or demo instance** you started yourself, never against someone's production site.
- Read each project's CONTRIBUTING and existing a11y issues first; do not file duplicates.
- **Check every finding by hand with real NVDA (Windows) or VoiceOver (macOS)** before filing. If you cannot reproduce it with a real screen reader, do not file it.
- At most **1 or 2 issues per project**, the clearest ones. One barrier per issue.
- Write a short, kind issue: steps to reproduce with a real screen reader, what you heard, what you expected, WCAG link, a suggested fix. Say that a tool helped you find it; do not paste a long AI report.
- Offer to send a PR if the fix is small. Respect "won't fix" answers.

Tasks:

- [ ] Choose 20 open-source web apps that run locally (e-commerce starters, booking, forums, CMS, project tools); write 2 to 3 journey YAMLs each (3 h)
- [ ] Run all journeys (free-tier models, cached), collect results into one table (2 h + run time)
- [ ] Triage: confirm top findings with real NVDA/VoiceOver; note false positives and feed them back into the eval (3 h)
- [ ] File 8 to 15 careful upstream issues (and 1 to 3 small PRs if possible) (3 h)
- [ ] Write `docs/REAL-WORLD.md`: what it found, false positives, cost, lessons (1.5 h)
- [ ] Launch post (blog / dev.to) + short demo video with audio replay; share in web-a11y Slack, r/accessibility, WebAIM list (2 h)
- [ ] Optional: MCP server with `run_journey` and `get_report` (2 h)
- [ ] Update CV and interview story with real numbers (1 h)

**MVP done (Week 5):** v0.2 released; real-world table for 20 apps; at least 8 confirmed upstream issues filed with care; launch post live.

---

## Scope-cut order (if behind)

1. MCP server
2. Pre-rendered TTS (keep Web Speech API)
3. Third LLM in the comparison
4. Hosted dashboard (keep local + video)
5. Postgres (dashboard reads JSON files)
6. Eval 30 flows -> 15 flows
7. PR comment -> report as a workflow artifact

Never cut: perception firewall, stuck detection, clean + barrier eval with published metrics, the "triage, not certification" message.
