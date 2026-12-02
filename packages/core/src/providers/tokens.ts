import type { LlmChatRequest } from '../types.ts';

/** Rough token count (about 4 characters per token). Used when a server sends no usage. */
export function estimateTokens(text: string): number {
  return Math.ceil(text.length / 4);
}

export function estimateRequestTokens(req: LlmChatRequest): number {
  let chars = 0;
  for (const m of req.messages) {
    chars += m.content.length;
    if (m.role === 'assistant' && m.toolCalls) chars += JSON.stringify(m.toolCalls).length;
  }
  chars += JSON.stringify(req.tools).length;
  return Math.ceil(chars / 4);
}
