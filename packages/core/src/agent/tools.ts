import {
  ELEMENT_LIST_KINDS,
  PRESS_KEYS,
  type AgentAction,
  type JsonSchema,
  type LlmToolDef,
} from '../types.ts';

type ActionName = AgentAction['name'];

function obj(properties: Record<string, JsonSchema> = {}, required: string[] = []): JsonSchema {
  return { type: 'object', properties, required, additionalProperties: false };
}

const levelArg = {
  level: { type: 'integer', minimum: 1, maximum: 6, description: 'Optional heading level 1-6.' },
};

/**
 * One tool per screen-reader command (DESIGN.md 4.1), plus note / done / give_up.
 * Written by hand so every provider (OpenAI-compatible, Gemini) accepts the schemas.
 */
const TOOL_TABLE: Readonly<Record<ActionName, { description: string; parameters: JsonSchema }>> = {
  read_next: { description: 'Read the next item (Down arrow).', parameters: obj() },
  read_previous: { description: 'Read the previous item (Up arrow).', parameters: obj() },
  next_heading: { description: 'Jump to the next heading (H).', parameters: obj(levelArg) },
  previous_heading: {
    description: 'Jump to the previous heading (Shift+H).',
    parameters: obj(levelArg),
  },
  next_landmark: { description: 'Jump to the next landmark region (D).', parameters: obj() },
  previous_landmark: { description: 'Jump to the previous landmark region.', parameters: obj() },
  next_link: { description: 'Jump to the next link (K).', parameters: obj() },
  previous_link: { description: 'Jump to the previous link.', parameters: obj() },
  next_form_field: { description: 'Jump to the next form field (F).', parameters: obj() },
  previous_form_field: { description: 'Jump to the previous form field.', parameters: obj() },
  next_button: { description: 'Jump to the next button (B).', parameters: obj() },
  list_elements: {
    description: 'List all headings, links, landmarks or form fields on the page. Costs 3 steps.',
    parameters: obj(
      { kind: { type: 'string', enum: [...ELEMENT_LIST_KINDS], description: 'What to list.' } },
      ['kind'],
    ),
  },
  where_am_i: { description: 'Say the current item again.', parameters: obj() },
  press_tab: {
    description: 'Press Tab: move focus to the next focusable control.',
    parameters: obj(),
  },
  press_shift_tab: { description: 'Press Shift+Tab: move focus back.', parameters: obj() },
  activate: {
    description: 'Activate the current item (Enter / Space): follow a link, press a button.',
    parameters: obj(),
  },
  type_text: {
    description:
      'Type text into the current field. Use {{name}} placeholders for test data, for example {{email}}.',
    parameters: obj({ text: { type: 'string', description: 'Text to type.' } }, ['text']),
  },
  press_key: {
    description: 'Press one key.',
    parameters: obj({ key: { type: 'string', enum: [...PRESS_KEYS], description: 'The key.' } }, [
      'key',
    ]),
  },
  jump_to_error: {
    description: 'Jump to the error message linked to the current field.',
    parameters: obj(),
  },
  go_to_top: { description: 'Go to the top of the page (Ctrl+Home).', parameters: obj() },
  note: {
    description: 'Write a short note to your memory, for example where something is. Costs 1 step.',
    parameters: obj({ text: { type: 'string', description: 'The note.' } }, ['text']),
  },
  done: {
    description: 'Say the task is complete. Only call this after you HEARD a confirmation.',
    parameters: obj(
      { summary: { type: 'string', description: 'What you heard that confirms it.' } },
      ['summary'],
    ),
  },
  give_up: {
    description: 'Stop because you are stuck. Say why and where.',
    parameters: obj(
      {
        reason: { type: 'string', description: 'Why you cannot go on.' },
        where: { type: 'string', description: 'Where on the page you are stuck.' },
      },
      ['reason', 'where'],
    ),
  },
};

export const AGENT_TOOL_NAMES = Object.keys(TOOL_TABLE) as ActionName[];

/** Tool definitions for the LLM. Stable order, so the prompt prefix can be cached. */
export function buildToolDefs(): LlmToolDef[] {
  return AGENT_TOOL_NAMES.map((name) => ({ name, ...TOOL_TABLE[name] }));
}
