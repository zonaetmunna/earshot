# Earshot GitHub Action

Runs Earshot screen-reader journeys on a preview URL and keeps **one** comment on the pull
request up to date. The comment shows each journey, where the agent got stuck, the likely
barrier and the WCAG criteria. Triage, not certification.

It is free: the default provider is **GitHub Models** with the workflow's own token.

## Example

```yaml
name: Earshot
on: pull_request

permissions:
  contents: read
  pull-requests: write # for the sticky comment
  models: read # for GitHub Models

jobs:
  journeys:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      # ... deploy a preview, or start your app in the job ...
      - uses: OWNER/earshot/action@v0 # replace OWNER with the repo owner
        with:
          base-url: http://localhost:3000
          tasks: tasks/*.yaml
          fail-on: never
```

### No LLM at all

`agent: baseline` runs the rule-based baseline agent. It needs no key and makes no LLM
requests. It is weaker than an LLM agent, but it is a free smoke test.

```yaml
- uses: OWNER/earshot/action@v0
  with:
    base-url: http://localhost:3000
    tasks: tasks/*.yaml
    agent: baseline
```

### Other free providers

```yaml
- uses: OWNER/earshot/action@v0
  with:
    base-url: ${{ steps.preview.outputs.url }}
    provider: groq
    model: llama-3.3-70b-versatile
    api-key: ${{ secrets.GROQ_API_KEY }}
    max-requests: 40
```

Keys go in through `api-key` from a secret. The action passes the key to the CLI in an
environment variable, never on the command line.

## Inputs

See `action.yml` for the full list. The most used ones:

| Input      | Default          | Meaning                                                                      |
| ---------- | ---------------- | ---------------------------------------------------------------------------- |
| `base-url` | (required)       | The site to test. Only test sites you own.                                   |
| `tasks`    | `tasks/*.yaml`   | Task files (globs).                                                          |
| `provider` | `github-models`  | `github-models`, `gemini`, `groq`, `ollama`, `openai-compatible`.            |
| `model`    | provider default | Model id.                                                                    |
| `api-key`  | empty            | Key for gemini, groq or openai-compatible (from a secret).                   |
| `fail-on`  | `never`          | `blocker`, `any` or `never`. Start with `never` until you trust the results. |
| `comment`  | `true`           | Post or update the sticky PR comment.                                        |

## How the sticky comment works

The comment starts with a hidden marker, `<!-- earshot-sticky-comment:default -->`. On
the next push the action finds the comment with this marker and edits it, so the pull
request never gets a pile of comments. Change `comment-id` if you need two separate
Earshot comments on one pull request.

## Notes

- This is a composite action. It installs Node 24, pnpm and the repo's dependencies,
  then installs Chromium for Playwright. The first run takes a few minutes.
- The run folder `.earshot/runs/` is uploaded as a workflow artifact.
