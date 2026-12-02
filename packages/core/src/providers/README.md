# LLM providers, cache and ledger

Everything here is free. There is no paid API and no SDK: we use plain `fetch`.

## Providers

| Kind                | Default URL                                | Key env var             | Notes                              |
| ------------------- | ------------------------------------------ | ----------------------- | ---------------------------------- |
| `ollama`            | `http://localhost:11434/v1`                | none                    | Local model. Use it for daily work |
| `gemini`            | `generativelanguage.googleapis.com/v1beta` | `GEMINI_API_KEY`        | Google AI Studio free tier         |
| `github-models`     | `https://models.github.ai/inference`       | `GITHUB_TOKEN`          | Free with a GitHub account         |
| `groq`              | `https://api.groq.com/openai/v1`           | `GROQ_API_KEY`          | Free tier                          |
| `openai-compatible` | `OPENAI_COMPAT_BASE_URL`                   | `OPENAI_COMPAT_API_KEY` | OpenRouter `:free`, LM Studio, ... |
| `fake`              | none                                       | none                    | Scripted answers, for tests        |
| `replay`            | none                                       | none                    | Answers only from the cache        |

`ProviderConfig.apiKeyEnv` is the NAME of an env var. Never put a key in a config file.

```ts
import { createProvider } from '@earshot/core/providers';

const llm = createProvider({ kind: 'ollama', model: 'qwen3:4b-instruct' });
```

## How a request travels

`createProvider` wraps a network provider like this:

1. **Cache** (outside). Same model and same request: the answer comes from
   `.earshot/cache/llm/<sha256>.json`. It costs 0 requests.
2. **Ledger** (optional). Counts requests and tokens per provider and per day. It stops
   with `budget_exhausted` when a daily limit is reached.
3. **Rate limit.** At most `rpm` requests per minute. On HTTP 429 it waits (it uses
   `Retry-After` when the server sends it) and tries again, up to 4 times.
4. **HTTP client** (OpenAI-compatible or Gemini).

## Cache modes

- `record` (default): use the cache when it has the answer, else ask and save.
- `replay`: cache only. A missing answer is a `cache_miss` error. Use it in CI.
- `refresh`: always ask, and overwrite the cache.

## Tests

Tests never call the network. Use `ScriptedProvider` (kind `fake`) or `ReplayProvider`.
