/**
 * Runner (owner: builder A).
 * Playwright + @guidepup/virtual-screen-reader, perception firewall, hybrid executor,
 * success checker, safety guard, task YAML loader, post-failure inspector, diagnoser.
 *
 * Agent-side code must not import this folder (ESLint perception firewall). It talks to
 * the runner only through `JourneySession` from types.ts.
 */
import type {
  Diagnoser,
  JourneySession,
  JourneySessionFactory,
  JourneySessionOptions,
} from '../types.ts';
import { createRuleDiagnoser } from './diagnoser.ts';
import { PlaywrightJourneySession } from './session.ts';

/** Contract factory: a Playwright journey session typed as `JourneySession`. */
export const createJourneySession: JourneySessionFactory = (opts) =>
  PlaywrightJourneySession.create(opts);

/** A session plus the rule diagnoser bound to it. */
export interface DiagnosedSession {
  session: JourneySession;
  /** Call only after a failed run: it freezes the session. */
  diagnoser: Diagnoser;
}

/**
 * Open a Playwright session and bind the post-failure diagnoser to it. This is what the
 * CLI and the benchmark use, so findings get DOM and axe evidence.
 */
export async function createDiagnosedSession(
  opts: JourneySessionOptions,
): Promise<DiagnosedSession> {
  const session = await PlaywrightJourneySession.create(opts);
  return { session, diagnoser: createRuleDiagnoser(session) };
}

export { PlaywrightJourneySession, createPlaywrightSession } from './session.ts';
export type { RunnerSessionOptions } from './session.ts';
export { loadTaskFile, parseTaskYaml, expandEnv, TaskSpecError } from './task-loader.ts';
export type { Env } from './task-loader.ts';
export { checkSuccess, urlMatches } from './success.ts';
export type { SuccessProbe } from './success.ts';
export { createOriginGuard, forbiddenActivateMatch } from './safety.ts';
export {
  createMasker,
  substitutePlaceholders,
  toObservation,
  UnknownPlaceholderError,
} from './perception.ts';
export { planCommand, FORM_FIELD_ROLES, LANDMARK_ROLES } from './commands.ts';
export type { CommandPlan, NavPlan, InputPlan } from './commands.ts';
export { inspectFailure, buildDomNote, summarizeAxe, toDiagnoserEvidence } from './inspector.ts';
export type { FailureEvidence, ElementFacts, PageFacts, InspectOptions } from './inspector.ts';
export {
  createRuleDiagnoser,
  classifyBarrier,
  buildFinding,
  FIX_HINTS,
  wcagLink,
} from './diagnoser.ts';
export type { EvidenceSource, Classification } from './diagnoser.ts';
export { isChromiumInstalled, launchChromium } from './browser.ts';
