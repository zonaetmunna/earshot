import {
  BARRIER_WCAG,
  FindingSchema,
  type AgentStep,
  type AxeViolationSummary,
  type BarrierType,
  type Confidence,
  type Finding,
  type Symptom,
} from '../types.ts';
import { BARRIER_INFO, SYMPTOM_GUESS } from './barriers.ts';
import { wcagLinks } from './wcag.ts';

export interface MakeFindingInput {
  barrierType: BarrierType;
  symptom: Symptom;
  step: number;
  confidence: Confidence;
  transcript: string[];
  /** Plain-English cause. Default: the fixed text for the barrier type. */
  cause?: string;
  axe?: AxeViolationSummary[];
  domNote?: string;
}

/**
 * Build a finding. WCAG criteria, fix hint and links ALWAYS come from the fixed tables,
 * whatever the caller (or an LLM) says.
 */
export function makeFinding(input: MakeFindingInput): Finding {
  const info = BARRIER_INFO[input.barrierType];
  const wcag = [...BARRIER_WCAG[input.barrierType]];
  const evidence: Finding['evidence'] = { transcript: input.transcript };
  if (input.axe !== undefined || input.domNote !== undefined) {
    evidence.diagnoser = { axe: input.axe ?? [] };
    if (input.domNote !== undefined) evidence.diagnoser.domNote = input.domNote;
  }
  return FindingSchema.parse({
    barrierType: input.barrierType,
    symptom: input.symptom,
    step: input.step,
    confidence: input.confidence,
    wcag,
    cause: input.cause ?? info.cause,
    fixHint: info.fixHint,
    evidence,
    links: [...wcagLinks(wcag), ...info.links],
  });
}

/** Re-apply the fixed tables to a finding (for findings that came from elsewhere). */
export function normaliseFinding(f: Finding): Finding {
  const info = BARRIER_INFO[f.barrierType];
  const wcag = [...BARRIER_WCAG[f.barrierType]];
  return {
    ...f,
    wcag,
    fixHint: info.fixHint,
    links: [...new Set([...wcagLinks(wcag), ...info.links])],
  };
}

/** One transcript line for evidence: `#27 activate -> "Send, button"`. */
export function transcriptLine(step: AgentStep): string {
  const { name, ...args } = step.action;
  const argText = Object.keys(args).length > 0 ? ` ${JSON.stringify(args)}` : '';
  const spoken = step.observation.spoken.join(' | ');
  const event = step.observation.event ? ` [${step.observation.event}]` : '';
  return `#${step.n} ${name}${argText} -> "${spoken}"${event}`;
}

/** The last `count` transcript lines up to and including step `upTo`. */
export function transcriptAround(steps: readonly AgentStep[], upTo: number, count = 4): string[] {
  return steps
    .filter((s) => s.n <= upTo)
    .slice(-count)
    .map(transcriptLine);
}

/**
 * A low-confidence finding from the symptom alone, used when no diagnoser ran.
 * Returns undefined for symptoms that are not accessibility findings.
 */
export function findingFromSymptom(
  symptom: Symptom,
  steps: readonly AgentStep[],
  stuckStep: number,
): Finding | undefined {
  const barrierType = SYMPTOM_GUESS[symptom];
  if (barrierType === undefined) return undefined;
  return makeFinding({
    barrierType,
    symptom,
    step: stuckStep,
    confidence: 'low',
    transcript: transcriptAround(steps, stuckStep),
  });
}
