# earshot CLI

Run screen-reader journeys from the terminal. Triage, not certification.

## Commands

```sh
# Run task files against your local site with a local model (free, default)
earshot run tasks/*.yaml --base-url http://localhost:3000

# Use a free API tier instead (the key is read from the env var, never from a flag)
earshot run tasks/*.yaml --base-url http://localhost:3000 --provider groq --max-requests 40

# Re-run with recorded LLM answers only: no network, no requests used
earshot run tasks/*.yaml --base-url http://localhost:3000 --replay

# Print a saved report
earshot report .earshot/runs/<folder>/run.json            # Markdown
earshot report .earshot/runs/<folder>/run.json --format summary

# No LLM at all: the rule-based baseline agent (0 requests)
earshot run tasks/*.yaml --base-url http://localhost:3000 --agent baseline

# Run the benchmark over the fixture site (starts the fixture server itself).
# Writes results.json, RESULTS.md and leaderboard.json (for the dashboard) to .earshot/bench
earshot bench --agent baseline --axe --repeats 1
earshot bench --agent llm --provider ollama --model qwen3:4b-instruct --filter contact

# Score benchmark results you already have, and write the leaderboard file
earshot bench --cases cases.json --results results.jsonl --out apps/dashboard/data/bench/results.json
```

Inside this repo, run it with `node packages/cli/src/main.ts ...` (Node 24 or newer).

## Main `run` flags

| Flag                                                             | Default              | Meaning                                                              |
| ---------------------------------------------------------------- | -------------------- | -------------------------------------------------------------------- |
| `--agent`                                                        | `llm`                | `llm`, or `baseline` (simple rules, no LLM, no key)                  |
| `--provider`                                                     | `ollama`             | `ollama`, `gemini`, `github-models`, `groq`, `openai-compatible`     |
| `--model`                                                        | per provider         | Model id                                                             |
| `--api-key-env`                                                  | per provider         | NAME of the env var with the key (for example `GROQ_API_KEY`)        |
| `--replay`                                                       | off                  | Answer only from the response cache                                  |
| `--cache-dir`                                                    | `.earshot/cache/llm` | Response cache folder                                                |
| `--max-steps`, `--max-minutes`, `--max-requests`, `--max-tokens` | from the task        | Budget per run                                                       |
| `--repeats`                                                      | from the task        | Run each task 1 to 10 times                                          |
| `--out`                                                          | `.earshot/runs`      | Each run writes `<out>/<time>/run.json` and `report.md`              |
| `--fail-on`                                                      | `never`              | `blocker`, `any` or `never` (exit code 1 when it matches)            |
| `--json`                                                         | off                  | Print the output paths as JSON on stdout (used by the GitHub Action) |

Bad flags stop the command before anything runs, with a clear message.
