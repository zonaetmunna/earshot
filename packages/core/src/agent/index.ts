/**
 * Agent loop (owner: builder B).
 * Prompt builder, tool schema, memory, stuck detector, LLM policy and a rule-based baseline.
 *
 * FIREWALL: never import playwright, @guidepup/*, axe-core or ../runner here.
 * ESLint enforces this (see eslint.config.js).
 */
export { runBaselineJourney, runJourney } from './loop.ts';
export type { RunJourneyOptions } from './loop.ts';
export { BaselineAgent, goalWords, matchPlaceholder, nameWords, scoreControl } from './baseline.ts';
export { FakeJourneySession } from './fake-session.ts';
export type { FakeItem, FakePage, FakeSessionOptions, FakeState } from './fake-session.ts';
export { maskSecrets } from './mask.ts';
export { AgentMemory, MAX_NOTES, summariseOlderSteps } from './memory.ts';
export { parseToolCall, placeholdersIn } from './parse-action.ts';
export type { ParseResult } from './parse-action.ts';
export { LlmPolicy } from './policy.ts';
export type { AgentPolicy, Decision, LlmPolicyOptions, PolicyContext } from './policy.ts';
export { buildMessages, buildUserPrompt, SYSTEM_PROMPT } from './prompt.ts';
export type { PromptInput } from './prompt.ts';
export { DEFAULT_STUCK_CONFIG, StuckDetector } from './stuck.ts';
export type { StuckConfig } from './stuck.ts';
export { AGENT_TOOL_NAMES, buildToolDefs } from './tools.ts';
