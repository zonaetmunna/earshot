/**
 * LLM providers (owner: builder B).
 * One OpenAI-compatible fetch client covers Ollama, Gemini (OpenAI endpoint), GitHub Models,
 * Groq and any compatible server. Plus a deterministic fake provider and a response
 * cache / replay provider. Tests must never call the network.
 *
 * Stub: replace with the real implementation. Keep the exported names.
 */
import type { LlmProvider, ProviderConfig } from '../types.ts';

export function createProvider(_config: ProviderConfig): LlmProvider {
  throw new Error('providers: createProvider is not implemented yet');
}
