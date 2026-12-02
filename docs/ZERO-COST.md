# Earshot: zero-cost plan ($0)

**Rule: this project must cost $0.** No paid API, no credit card, no paid hosting. This file overrides any cost or provider choice in `DESIGN.md` and `TASKS.md`.

> Free tiers change often. Check each one's current limits on the day you sign up, and never add a credit card.

## Your machine
Ryzen 5 7540U (12 threads), 14 GB RAM, no NVIDIA GPU. Good for: Playwright, the virtual screen reader, small local LLMs (3–4B parameters, quantized) for development.

## What replaces each paid part

| Part | Paid plan in DESIGN.md | $0 replacement |
|---|---|---|
| LLM for development | Claude Haiku | **Ollama on your laptop** with a small tool-calling model (e.g. Qwen3 4B or Gemma 3 4B, Q4). Slow but free and unlimited. Close other apps; you need ~4 GB of free RAM. |
| LLM for benchmark runs | Claude Haiku, $100 cap | **Free API tiers, no card:** Google AI Studio (Gemini Flash free tier), **GitHub Models** (free with your GitHub account, rate-limited), Groq free tier, OpenRouter `:free` models. Keep the provider interface, so any of them plugs in. |
| LLM in the GitHub Action | User's paid key | **GitHub Models via `GITHUB_TOKEN`** if available for Actions (check the current docs for the `models: read` permission), or the user brings their own free key. |
| Cost ledger | $ caps | Keep it, but count **requests and tokens** against each free tier's rate limits, and back off on HTTP 429. |
| Replay mode | Optional | **Required.** Cache every LLM response by (prompt hash, model). Re-running the benchmark uses the cache, which costs 0 requests. |
| Database | Postgres | **SQLite or JSON files** for the CLI and benchmark. Postgres only in the optional self-host Docker Compose. |
| Dashboard hosting | Paid host | **Static site** (Next.js `output: 'export'`) on **GitHub Pages** or **Vercel Hobby**. Reports are JSON files built into the site. |
| Audio replay | TTS API | **Browser Web Speech API** (`speechSynthesis`) reads the transcript in the browser. Free. |
| CI | GitHub Actions | Free for **public** repos. Keep the repo public. |

## How to keep it inside free limits
- Develop and debug with the **local model** only. Use free API models only for real benchmark runs.
- Benchmark size: ~30 flows × 2 variants × 2–3 models × 1–3 repeats. Spread runs over several days if you hit daily limits; the cache means you never pay twice.
- Use short prompts: send only the last N screen-reader lines plus a summary, not the full history.
- Report the **model name and settings** in the results table, so free-tier models are a fair, documented choice.

## Changes to TASKS.md
- Week 0: install Ollama, pull one small model, and create free keys (Google AI Studio, GitHub Models, Groq). No card anywhere.
- Week 2: the cost ledger counts requests and tokens per provider, plus a response cache (replay).
- Week 3 benchmark: local model + 2 free API models instead of Haiku.
- Week 4: the dashboard is a static export on GitHub Pages; SQLite/JSON instead of Postgres.
