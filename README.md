# Earshot (working name)

**The open-source, CI-native screen-reader journey agent.**

Earshot sends an AI agent through real tasks on your website, like "create an account" or
"add to cart and check out". The agent **cannot see the page**. It only hears what a
screen reader says, and it can only use screen-reader commands (next item, next heading,
next form field, activate, type). When it gets stuck, Earshot tells you where, why, which
WCAG criterion is involved, and how to fix it. You can listen to the whole session.

> **Triage, not certification.** Earshot finds likely barriers. It does not prove your
> site is accessible, and it does not replace testing with blind people or with real
> screen readers.

Status: early scaffold. The shared contract is in place; the runner, agent, benchmark,
CLI and dashboard are being built. See [docs/DESIGN.md](docs/DESIGN.md),
[docs/TASKS.md](docs/TASKS.md) and [docs/CONTRACTS.md](docs/CONTRACTS.md).

## Cost: $0

Earshot runs at zero cost. Use a local model with Ollama, or a free API tier (Gemini free
tier, GitHub Models, Groq). Every LLM answer is cached, so a re-run costs nothing. Tests
never call a network LLM. See [docs/ZERO-COST.md](docs/ZERO-COST.md).

## Repo layout

| Path                           | What it is                                                |
| ------------------------------ | --------------------------------------------------------- |
| `packages/core/src/types.ts`   | The shared contract (types and zod schemas)               |
| `packages/core/src/runner/`    | Playwright + virtual screen reader, success check, safety |
| `packages/core/src/agent/`     | Agent loop, prompts, stuck detection                      |
| `packages/core/src/providers/` | LLM providers (Ollama, free APIs, fake, replay)           |
| `packages/core/src/report/`    | `run.json` and `report.md`                                |
| `packages/bench/`              | Benchmark harness and scoring                             |
| `packages/cli/`                | The `earshot` command                                     |
| `apps/fixtures/`               | Small HTML test pages, clean and with seeded barriers     |
| `apps/dashboard/`              | Static Next.js dashboard with audio replay                |
| `action/`                      | GitHub Action                                             |

## Develop

You need Node 24 or newer and pnpm.

```bash
pnpm install
pnpm --filter @earshot/core exec playwright install chromium
pnpm lint
pnpm typecheck
pnpm test
```

## How it works (planned)

```
task.yaml -> Playwright + Guidepup virtual screen reader -> spoken text only
          -> LLM agent picks the next screen-reader command -> repeat
          -> success check, stuck detection -> report (JSON, Markdown, PR comment, audio)
```

```yaml
id: contact-form
goal: 'Find the contact form and send a message asking about delivery times.'
start_url: '${BASE_URL}/'
test_data: { name: 'Sam Tester', email: '${SECRET_TEST_EMAIL}' }
success: { url_matches: '/contact/thanks' }
budget: { max_steps: 60 }
```

Related work we respect and learn from: BrowserStack Screen Reader Experience Agent,
Evinced, A11yGent, TaskAudit, InterA11y, accessibility-evidence-engine,
accessibility-agent, Tactual, and Guidepup, which Earshot is built on.

## Licence

Apache-2.0. See [LICENSE](LICENSE).
