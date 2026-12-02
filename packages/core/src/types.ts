/**
 * THE CONTRACT. Shared types for every Earshot package.
 *
 * Rules:
 * - Data that crosses a boundary (YAML in, JSON out, LLM tool calls) has a zod schema.
 *   Its TypeScript type is inferred from the schema, so the two never drift apart.
 * - Behaviour (sessions, providers, caches) is a plain interface.
 * - Change this file only with a note in docs/CONTRACTS.md. All four builders depend on it.
 *
 * See docs/CONTRACTS.md for who owns which folder.
 */
import { z } from 'zod';

// ---------------------------------------------------------------------------
// 1. Task spec (YAML)
// ---------------------------------------------------------------------------

/** One condition the runner checks from outside the agent. */
export const SuccessConditionSchema = z.union([
  z.object({ url_matches: z.string().min(1) }).strict(),
  z.object({ text_visible: z.string().min(1) }).strict(),
  z.object({ selector_exists: z.string().min(1) }).strict(),
]);
export type SuccessConditionYaml = z.infer<typeof SuccessConditionSchema>;

/** A normalised success condition (what the runner works with). */
export type SuccessCondition =
  | { kind: 'url_matches'; pattern: string }
  | { kind: 'text_visible'; text: string }
  | { kind: 'selector_exists'; selector: string };

/** `any`: one condition is enough. `all`: every condition must hold. */
export interface SuccessCheck {
  mode: 'any' | 'all';
  conditions: SuccessCondition[];
}

export const SuccessCheckYamlSchema = z.union([
  SuccessConditionSchema,
  z.object({ any: z.array(SuccessConditionSchema).min(1) }).strict(),
  z.object({ all: z.array(SuccessConditionSchema).min(1) }).strict(),
]);

/** Limits for one run. We count requests and tokens, not dollars (zero-cost rule). */
export interface Budget {
  maxSteps: number;
  maxMinutes: number;
  /** Max LLM requests in this run. Free tiers limit requests per minute and per day. */
  maxRequests?: number;
  /** Max input + output tokens in this run. */
  maxTokens?: number;
}

export interface SafetyRules {
  /** Requests to other origins are blocked by the runner. Empty means: start URL origin only. */
  allowedOrigins: string[];
  /** The runner refuses `activate` on items whose spoken name matches one of these. */
  forbidActivateNames: string[];
}

/** A parsed, validated task. YAML keys are snake_case; this type is camelCase. */
export interface TaskSpec {
  id: string;
  goal: string;
  startUrl: string;
  /** Values never reach the LLM. The agent only sees the names as `{{name}}`. */
  testData: Record<string, string>;
  success: SuccessCheck;
  /** Shortcut for `budget.maxSteps`. */
  maxSteps: number;
  budget: Budget;
  safety: SafetyRules;
  /** Run the journey this many times and report the majority. */
  repeats: number;
}

export const DEFAULT_BUDGET: Budget = { maxSteps: 60, maxMinutes: 5 };

function normaliseCondition(c: SuccessConditionYaml): SuccessCondition {
  if ('url_matches' in c) return { kind: 'url_matches', pattern: c.url_matches };
  if ('text_visible' in c) return { kind: 'text_visible', text: c.text_visible };
  return { kind: 'selector_exists', selector: c.selector_exists };
}

function normaliseSuccess(s: z.infer<typeof SuccessCheckYamlSchema>): SuccessCheck {
  if ('any' in s) return { mode: 'any', conditions: s.any.map(normaliseCondition) };
  if ('all' in s) return { mode: 'all', conditions: s.all.map(normaliseCondition) };
  return { mode: 'all', conditions: [normaliseCondition(s)] };
}

/**
 * Schema for one task YAML file (after `${ENV}` expansion, which the loader does first).
 * Parsing returns a normalised `TaskSpec`.
 */
export const TaskSpecYamlSchema = z
  .object({
    id: z.string().regex(/^[a-z0-9][a-z0-9-]*$/, 'id must be kebab-case'),
    goal: z.string().min(1),
    start_url: z.string().min(1),
    test_data: z.record(z.string(), z.string()).default({}),
    success: SuccessCheckYamlSchema,
    budget: z
      .object({
        max_steps: z.number().int().positive().default(DEFAULT_BUDGET.maxSteps),
        max_minutes: z.number().positive().default(DEFAULT_BUDGET.maxMinutes),
        max_requests: z.number().int().positive().optional(),
        max_tokens: z.number().int().positive().optional(),
      })
      .strict()
      .default({ max_steps: DEFAULT_BUDGET.maxSteps, max_minutes: DEFAULT_BUDGET.maxMinutes }),
    safety: z
      .object({
        allowed_origins: z.array(z.string()).default([]),
        forbid_activate_names: z.array(z.string()).default([]),
      })
      .strict()
      .default({ allowed_origins: [], forbid_activate_names: [] }),
    repeats: z.number().int().min(1).max(10).default(1),
  })
  .strict()
  .transform((t): TaskSpec => {
    const budget: Budget = { maxSteps: t.budget.max_steps, maxMinutes: t.budget.max_minutes };
    if (t.budget.max_requests !== undefined) budget.maxRequests = t.budget.max_requests;
    if (t.budget.max_tokens !== undefined) budget.maxTokens = t.budget.max_tokens;
    return {
      id: t.id,
      goal: t.goal,
      startUrl: t.start_url,
      testData: t.test_data,
      success: normaliseSuccess(t.success),
      maxSteps: budget.maxSteps,
      budget,
      safety: {
        allowedOrigins: t.safety.allowed_origins,
        forbidActivateNames: t.safety.forbid_activate_names,
      },
      repeats: t.repeats,
    };
  });

// ---------------------------------------------------------------------------
// 2. Screen-reader commands (the agent's only way to act)
// ---------------------------------------------------------------------------

export const ELEMENT_LIST_KINDS = ['headings', 'links', 'landmarks', 'form_fields'] as const;
export type ElementListKind = (typeof ELEMENT_LIST_KINDS)[number];

export const PRESS_KEYS = [
  'Enter',
  'Escape',
  'ArrowUp',
  'ArrowDown',
  'ArrowLeft',
  'ArrowRight',
  'Space',
  'Home',
  'End',
] as const;
export type PressKey = (typeof PRESS_KEYS)[number];

const noArgs = <N extends string>(name: N) => z.object({ name: z.literal(name) }).strict();
const headingLevel = z.number().int().min(1).max(6).optional();

/** Screen-reader commands. The runner executes these. See DESIGN.md 4.1. */
export const SrCommandSchema = z.discriminatedUnion('name', [
  noArgs('read_next'),
  noArgs('read_previous'),
  z.object({ name: z.literal('next_heading'), level: headingLevel }).strict(),
  z.object({ name: z.literal('previous_heading'), level: headingLevel }).strict(),
  noArgs('next_landmark'),
  noArgs('previous_landmark'),
  noArgs('next_link'),
  noArgs('previous_link'),
  noArgs('next_form_field'),
  noArgs('previous_form_field'),
  noArgs('next_button'),
  z.object({ name: z.literal('list_elements'), kind: z.enum(ELEMENT_LIST_KINDS) }).strict(),
  noArgs('where_am_i'),
  noArgs('press_tab'),
  noArgs('press_shift_tab'),
  noArgs('activate'),
  /** `text` may contain `{{placeholder}}` names from `TaskSpec.testData`. */
  z.object({ name: z.literal('type_text'), text: z.string() }).strict(),
  z.object({ name: z.literal('press_key'), key: z.enum(PRESS_KEYS) }).strict(),
  noArgs('jump_to_error'),
  noArgs('go_to_top'),
]);
export type SrCommand = z.infer<typeof SrCommandSchema>;
export type SrCommandName = SrCommand['name'];

export const SR_COMMAND_NAMES = SrCommandSchema.options.map(
  (o) => o.shape.name.value,
) as readonly SrCommandName[];

/** How many steps a command costs. `list_elements` is slow in a real screen reader too. */
export function stepCost(cmd: SrCommand): number {
  return cmd.name === 'list_elements' ? 3 : 1;
}

/** Agent-only tools. They never reach the runner. */
export const MetaCommandSchema = z.discriminatedUnion('name', [
  z.object({ name: z.literal('note'), text: z.string().min(1) }).strict(),
  z.object({ name: z.literal('done'), summary: z.string() }).strict(),
  z.object({ name: z.literal('give_up'), reason: z.string(), where: z.string() }).strict(),
]);
export type MetaCommand = z.infer<typeof MetaCommandSchema>;

/** Everything the LLM may call: one per turn. */
export const AgentActionSchema = z.union([SrCommandSchema, MetaCommandSchema]);
export type AgentAction = z.infer<typeof AgentActionSchema>;

export function isSrCommand(a: AgentAction): a is SrCommand {
  return (SR_COMMAND_NAMES as readonly string[]).includes(a.name);
}

// ---------------------------------------------------------------------------
// 3. Observation: the perception firewall
// ---------------------------------------------------------------------------

export const SR_EVENTS = [
  'page_loaded',
  'no_more_items',
  'blocked_by_safety',
  'not_testable',
] as const;
export type SrEvent = (typeof SR_EVENTS)[number];

/**
 * What the agent gets back after a command. Spoken lines ONLY.
 * Never add DOM, HTML, URLs, selectors or screenshots here (DESIGN.md 3.5).
 */
export const SrObservationSchema = z
  .object({
    spoken: z.array(z.string()),
    event: z.enum(SR_EVENTS).optional(),
  })
  .strict();
export type SrObservation = z.infer<typeof SrObservationSchema>;

// ---------------------------------------------------------------------------
// 4. Screen-reader session (runner side, builder A)
// ---------------------------------------------------------------------------

/** A virtual screen reader on one browser page. */
export interface ScreenReaderSession {
  /** Open the URL, start the screen reader, speak "page loaded, <title>". */
  start(url: string): Promise<SrObservation>;
  /** Run one command. Returns only the NEW spoken lines. */
  perform(cmd: SrCommand): Promise<SrObservation>;
  /** Full spoken log since `start` (values already masked). */
  spoken(): readonly string[];
  /** Close the page and browser context. Safe to call twice. */
  close(): Promise<void>;
}

export interface SuccessResult {
  ok: boolean;
  /** Which conditions held, in the same order as `SuccessCheck.conditions`. */
  matched: boolean[];
}

/**
 * What the agent loop gets from the runner. It adds two things that do not leak the
 * page to the LLM: an opaque cursor key (for loop/trap detection) and the success check.
 * The agent loop must never pass `cursorKey()` into a prompt.
 */
export interface JourneySession extends ScreenReaderSession {
  /** Opaque hash of the current virtual cursor position. */
  cursorKey(): string;
  /** Check `TaskSpec.success` against the real page. */
  checkSuccess(): Promise<SuccessResult>;
}

export interface JourneySessionOptions {
  task: TaskSpec;
  headless?: boolean;
  /** Wait after each action for live regions (ms). Default 300. */
  settleMs?: number;
}

export type JourneySessionFactory = (opts: JourneySessionOptions) => Promise<JourneySession>;

// ---------------------------------------------------------------------------
// 5. LLM providers (builder B). All free: Ollama, Gemini, GitHub Models, Groq, any
//    OpenAI-compatible endpoint. Tests use the fake or replay provider only.
// ---------------------------------------------------------------------------

export const PROVIDER_KINDS = [
  'ollama',
  'gemini',
  'github-models',
  'groq',
  'openai-compatible',
  'fake',
  'replay',
] as const;
export type ProviderKind = (typeof PROVIDER_KINDS)[number];

export interface ProviderConfig {
  kind: ProviderKind;
  model: string;
  baseUrl?: string;
  /** NAME of the env var that holds the key. Never the key itself. */
  apiKeyEnv?: string;
  /** Requests per minute we allow ourselves (free-tier rate limit). */
  rpm?: number;
}

/** JSON Schema object for tool parameters (kept loose on purpose). */
export type JsonSchema = Record<string, unknown>;

export interface LlmToolDef {
  name: string;
  description: string;
  parameters: JsonSchema;
}

export interface LlmToolCall {
  id: string;
  name: string;
  /** Parsed JSON arguments. Validate with `AgentActionSchema` before use. */
  arguments: Record<string, unknown>;
}

export type LlmMessage =
  | { role: 'system'; content: string }
  | { role: 'user'; content: string }
  | { role: 'assistant'; content: string; toolCalls?: LlmToolCall[] }
  | { role: 'tool'; toolCallId: string; content: string };

export interface LlmChatRequest {
  messages: LlmMessage[];
  tools: LlmToolDef[];
  toolChoice?: 'auto' | 'required';
  maxOutputTokens?: number;
  temperature?: number;
}

export const LlmUsageSchema = z
  .object({
    requests: z.number().int().nonnegative(),
    inputTokens: z.number().int().nonnegative(),
    outputTokens: z.number().int().nonnegative(),
    /** Requests answered from the response cache (cost 0). */
    cachedRequests: z.number().int().nonnegative(),
  })
  .strict();
export type LlmUsage = z.infer<typeof LlmUsageSchema>;

export const EMPTY_USAGE: LlmUsage = {
  requests: 0,
  inputTokens: 0,
  outputTokens: 0,
  cachedRequests: 0,
};

export interface LlmChatResponse {
  model: string;
  toolCalls: LlmToolCall[];
  text?: string;
  usage: LlmUsage;
  /** True when this answer came from the cache/replay, not the network. */
  fromCache: boolean;
  finishReason: 'tool_calls' | 'stop' | 'length' | 'error';
}

export type LlmErrorCode =
  'rate_limited' | 'auth' | 'network' | 'bad_response' | 'cache_miss' | 'budget_exhausted';

export interface LlmProvider {
  readonly kind: ProviderKind;
  readonly model: string;
  chat(req: LlmChatRequest, opts?: { signal?: AbortSignal }): Promise<LlmChatResponse>;
}

/** Response cache keyed by hash(model + request). Required by the zero-cost rule. */
export interface ResponseCache {
  key(model: string, req: LlmChatRequest): string;
  get(key: string): Promise<LlmChatResponse | undefined>;
  set(key: string, value: LlmChatResponse): Promise<void>;
}

// ---------------------------------------------------------------------------
// 6. Steps, symptoms, barriers, findings, WCAG
// ---------------------------------------------------------------------------

/** WCAG 2.2 criteria Earshot maps to (DESIGN.md 5.4). The LLM never invents these. */
export const WCAG_CRITERIA = [
  '1.1.1',
  '1.3.1',
  '1.3.2',
  '2.1.1',
  '2.1.2',
  '2.2.2',
  '2.4.1',
  '2.4.2',
  '2.4.3',
  '2.4.4',
  '2.4.6',
  '2.5.3',
  '3.2.2',
  '3.3.1',
  '3.3.2',
  '3.3.3',
  '3.3.7',
  '3.3.8',
  '4.1.2',
  '4.1.3',
] as const;
export const WcagCriterionSchema = z.enum(WCAG_CRITERIA);
export type WcagCriterion = z.infer<typeof WcagCriterionSchema>;

/** What the stuck detector sees (a symptom, not a cause). DESIGN.md 3.6. */
export const SYMPTOMS = [
  'budget_exhausted',
  'timeout',
  'loop',
  'possible_focus_trap',
  'no_progress',
  'silent_control',
  'agent_gave_up',
  'false_completion',
  'blocked_by_safety',
] as const;
export const SymptomSchema = z.enum(SYMPTOMS);
export type Symptom = z.infer<typeof SymptomSchema>;

/** Barrier types (the cause). Seeded in the benchmark, mapped by the diagnoser. */
export const BARRIER_TYPES = [
  'focus_trap',
  'div_as_button',
  'unlabeled_input',
  'unannounced_error',
  'unannounced_status',
  'missing_headings',
  'modal_no_focus',
  'custom_select_no_aria',
  'image_captcha',
  'infinite_scroll',
  'icon_button_no_name',
  'wrong_reading_order',
  'label_mismatch',
  'redundant_entry',
  'date_picker_mouse_only',
  'auto_moving_content',
  'unknown',
] as const;
export const BarrierTypeSchema = z.enum(BARRIER_TYPES);
export type BarrierType = z.infer<typeof BarrierTypeSchema>;

/** Fixed WCAG list per barrier type (DESIGN.md 6.1). */
export const BARRIER_WCAG: Readonly<Record<BarrierType, readonly WcagCriterion[]>> = {
  focus_trap: ['2.1.2'],
  div_as_button: ['2.1.1', '4.1.2'],
  unlabeled_input: ['1.3.1', '3.3.2', '4.1.2'],
  unannounced_error: ['3.3.1', '4.1.3'],
  unannounced_status: ['4.1.3'],
  missing_headings: ['1.3.1', '2.4.6'],
  modal_no_focus: ['2.4.3'],
  custom_select_no_aria: ['4.1.2'],
  image_captcha: ['3.3.8', '1.1.1'],
  infinite_scroll: ['2.1.1', '2.4.3'],
  icon_button_no_name: ['1.1.1', '4.1.2'],
  wrong_reading_order: ['1.3.2'],
  label_mismatch: ['2.5.3'],
  redundant_entry: ['3.3.7'],
  date_picker_mouse_only: ['2.1.1'],
  auto_moving_content: ['2.2.2'],
  unknown: [],
};

export const BarrierKindSchema = z.enum(['blocking', 'degrading']);
export type BarrierKind = z.infer<typeof BarrierKindSchema>;

export const ConfidenceSchema = z.enum(['high', 'medium', 'low']);
export type Confidence = z.infer<typeof ConfidenceSchema>;

/** One agent step, as stored in reports. Test-data values are already masked. */
export const AgentStepSchema = z
  .object({
    n: z.number().int().positive(),
    action: AgentActionSchema,
    observation: SrObservationSchema,
    ms: z.number().nonnegative(),
    usage: LlmUsageSchema.optional(),
    /** Opaque cursor hash, for stuck detection only. Never sent to the LLM. */
    cursorKey: z.string().optional(),
  })
  .strict();
export type AgentStep = z.infer<typeof AgentStepSchema>;

/** Short axe-core result, used by the diagnoser and the axe baseline. */
export const AxeViolationSummarySchema = z
  .object({
    id: z.string(),
    impact: z.enum(['minor', 'moderate', 'serious', 'critical']).nullable(),
    help: z.string(),
    targets: z.array(z.string()),
  })
  .strict();
export type AxeViolationSummary = z.infer<typeof AxeViolationSummarySchema>;

export const FindingSchema = z
  .object({
    barrierType: BarrierTypeSchema,
    symptom: SymptomSchema,
    /** Step where the trouble starts. */
    step: z.number().int().nonnegative(),
    confidence: ConfidenceSchema,
    wcag: z.array(WcagCriterionSchema),
    cause: z.string(),
    fixHint: z.string(),
    evidence: z
      .object({
        transcript: z.array(z.string()),
        diagnoser: z
          .object({
            axe: z.array(AxeViolationSummarySchema),
            domNote: z.string().optional(),
          })
          .strict()
          .optional(),
      })
      .strict(),
    links: z.array(z.string()),
  })
  .strict();
export type Finding = z.infer<typeof FindingSchema>;

/** Input for the diagnoser (runner side: it MAY read the DOM, the agent may not). */
export interface DiagnoseInput {
  task: TaskSpec;
  symptom: Symptom;
  steps: AgentStep[];
  stuckStep: number;
}

export interface Diagnoser {
  diagnose(input: DiagnoseInput): Promise<Finding[]>;
}

// ---------------------------------------------------------------------------
// 7. Journey result and report (run.json)
// ---------------------------------------------------------------------------

export const RUN_STATUSES = [
  'completed',
  'stuck',
  'false_completion',
  'budget_exhausted',
  'error',
  'not_testable',
] as const;
export const RunStatusSchema = z.enum(RUN_STATUSES);
export type RunStatus = z.infer<typeof RunStatusSchema>;

/** The result of ONE run (one repeat) of one task. */
export const JourneyResultSchema = z
  .object({
    taskId: z.string(),
    repeatIndex: z.number().int().nonnegative(),
    status: RunStatusSchema,
    provider: z.enum(PROVIDER_KINDS),
    model: z.string(),
    modelFallback: z.boolean(),
    steps: z.array(AgentStepSchema),
    findings: z.array(FindingSchema),
    usage: LlmUsageSchema,
    success: z.object({ ok: z.boolean(), matched: z.array(z.boolean()) }).strict(),
    startedAt: z.iso.datetime(),
    finishedAt: z.iso.datetime(),
    error: z.string().optional(),
  })
  .strict();
export type JourneyResult = z.infer<typeof JourneyResultSchema>;

/** One task across all repeats, with the majority vote. */
export const JourneyReportSchema = z
  .object({
    taskId: z.string(),
    goal: z.string(),
    /** `flaky` means repeats disagree (for example 1 of 3 stuck). */
    verdict: z.enum(['completed', 'stuck', 'flaky', 'error', 'not_testable']),
    repeats: z
      .object({
        total: z.number().int().positive(),
        completed: z.number().int().nonnegative(),
        stuckSamePlace: z.number().int().nonnegative(),
      })
      .strict(),
    /** Findings confirmed by the vote (>= 2 of 3) get confidence high. */
    findings: z.array(FindingSchema),
    runs: z.array(JourneyResultSchema),
  })
  .strict();
export type JourneyReport = z.infer<typeof JourneyReportSchema>;

export const REPORT_SCHEMA_ID = 'earshot.report/v1';

/** The top-level `run.json` file. */
export const ReportSchema = z
  .object({
    schema: z.literal(REPORT_SCHEMA_ID),
    generatedAt: z.iso.datetime(),
    tool: z.object({ name: z.literal('earshot'), version: z.string() }).strict(),
    provider: z.enum(PROVIDER_KINDS),
    model: z.string(),
    usage: LlmUsageSchema,
    journeys: z.array(JourneyReportSchema),
    /** Always printed. Earshot is triage, not certification. */
    disclaimer: z.string(),
  })
  .strict();
export type Report = z.infer<typeof ReportSchema>;

export const DISCLAIMER =
  'Triage, not certification. Earshot finds likely barriers with a virtual screen reader. ' +
  'It does not prove a site is accessible and does not replace testing with blind people.';

// ---------------------------------------------------------------------------
// 8. Benchmark (builder C)
// ---------------------------------------------------------------------------

/** A seeded barrier in a benchmark case (ground truth). */
export const BarrierSchema = z
  .object({
    type: BarrierTypeSchema,
    kind: BarrierKindSchema,
    wcag: z.array(WcagCriterionSchema),
    /** Steps where a finding counts as a match, inclusive. */
    stepWindow: z.tuple([z.number().int(), z.number().int()]).optional(),
    /** Short human note: where on the page the barrier is. */
    where: z.string().optional(),
  })
  .strict();
export type Barrier = z.infer<typeof BarrierSchema>;

export const BenchmarkCaseSchema = z
  .object({
    id: z.string(),
    flow: z.string(),
    /** `clean` or a barrier variant name, e.g. `modal-no-focus`. */
    variant: z.string(),
    /** Path to the task YAML, relative to the benchmark root. */
    taskFile: z.string(),
    completable: z.boolean(),
    barriers: z.array(BarrierSchema),
  })
  .strict();
export type BenchmarkCase = z.infer<typeof BenchmarkCaseSchema>;

export const BenchmarkResultSchema = z
  .object({
    caseId: z.string(),
    tool: z.enum(['agent', 'axe']),
    provider: z.enum(PROVIDER_KINDS).optional(),
    model: z.string().optional(),
    repeatIndex: z.number().int().nonnegative(),
    status: RunStatusSchema.optional(),
    findings: z.array(FindingSchema),
    match: z
      .object({
        tp: z.number().int().nonnegative(),
        fp: z.number().int().nonnegative(),
        fn: z.number().int().nonnegative(),
      })
      .strict(),
    steps: z.number().int().nonnegative(),
    usage: LlmUsageSchema,
  })
  .strict();
export type BenchmarkResult = z.infer<typeof BenchmarkResultSchema>;

const Rate = z.number().min(0).max(1);

/** One row of the results table (DESIGN.md 6.4). Rates are 0..1. */
export const BenchmarkSummarySchema = z.object({
  tool: z.enum(['agent', 'axe']),
  model: z.string().optional(),
  cases: z.number().int().nonnegative(),
  cleanCompletion: Rate.nullable(),
  recall: Rate,
  precision: Rate,
  falsePositiveRate: Rate,
  stepsMean: z.number().nonnegative().nullable(),
  stepsP90: z.number().nonnegative().nullable(),
  usage: LlmUsageSchema,
});
export type BenchmarkSummary = z.infer<typeof BenchmarkSummarySchema>;

/** Leaderboard file the dashboard reads (`data/bench/*.json`), written by `earshot bench`. */
export const BENCH_SUMMARY_SCHEMA_ID = 'earshot.bench-summary/v1';
export const BenchSummaryFileSchema = z.object({
  schema: z.literal(BENCH_SUMMARY_SCHEMA_ID),
  generatedAt: z.iso.datetime(),
  /** Which agents made these numbers, in plain words. */
  note: z.string().optional(),
  rows: z.array(BenchmarkSummarySchema),
});
export type BenchSummaryFile = z.infer<typeof BenchSummaryFileSchema>;

/** Model name of the rule-based baseline agent (no LLM). It runs under provider `fake`. */
export const BASELINE_MODEL = 'baseline-rules';

/** "model (provider)" for reports, or "baseline-rules (no LLM)" for the baseline agent. */
export function modelLabel(model: string, provider: ProviderKind): string {
  return model.startsWith(BASELINE_MODEL) ? `${model} (no LLM)` : `${model} (${provider})`;
}
