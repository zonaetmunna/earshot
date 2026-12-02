import { AgentActionSchema, type AgentAction, type LlmToolCall } from '../types.ts';

export type ParseResult = { ok: true; action: AgentAction } | { ok: false; error: string };

const PLACEHOLDER = /\{\{\s*([A-Za-z0-9_.-]+)\s*\}\}/g;

/** Names used as `{{name}}` in a text. */
export function placeholdersIn(text: string): string[] {
  return [...text.matchAll(PLACEHOLDER)].map((m) => m[1] ?? '');
}

/** Small models send `null` for optional args, numbers as strings, or repeat the name. */
function cleanArgs(name: string, args: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(args)) {
    if (v === null || v === undefined || k === 'name') continue;
    out[k] = v;
  }
  if ((name === 'next_heading' || name === 'previous_heading') && typeof out.level === 'string') {
    const n = Number(out.level);
    if (Number.isInteger(n)) out.level = n;
  }
  return out;
}

/**
 * Turn an LLM tool call into a checked `AgentAction`. The error text is short and is
 * shown to the model on its next turn.
 */
export function parseToolCall(call: LlmToolCall, placeholderNames: readonly string[]): ParseResult {
  if ('_invalidJson' in call.arguments) {
    return { ok: false, error: `The arguments for ${call.name} were not valid JSON.` };
  }
  const parsed = AgentActionSchema.safeParse({
    ...cleanArgs(call.name, call.arguments),
    name: call.name,
  });
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    const where = issue && issue.path.length > 0 ? ` (${issue.path.join('.')})` : '';
    return {
      ok: false,
      error: `Bad call to ${call.name}${where}: ${issue?.message ?? 'invalid'}.`,
    };
  }
  const action = parsed.data;
  if (action.name === 'type_text') {
    const unknown = placeholdersIn(action.text).filter((p) => !placeholderNames.includes(p));
    if (unknown.length > 0) {
      const allowed = placeholderNames.map((p) => `{{${p}}}`).join(', ') || 'none';
      return {
        ok: false,
        error: `Unknown placeholder ${unknown.map((u) => `{{${u}}}`).join(', ')}. You can use: ${allowed}.`,
      };
    }
  }
  return { ok: true, action };
}
