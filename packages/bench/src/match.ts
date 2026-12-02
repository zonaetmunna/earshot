/**
 * Match findings to seeded barriers (ground truth).
 *
 * Rules (DESIGN.md 6.2):
 * - A finding matches a barrier when the barrier type is the same, or (in `family` mode)
 *   when both are in the same family. Example: a `silent_control` finding with type
 *   `unknown` matches a `div_as_button` barrier.
 * - If the barrier has a `stepWindow`, the finding's step must be inside it, plus or minus
 *   `stepTolerance`. Static tools (axe) have no steps, so they use `ignoreLocation`.
 * - Matching is one-to-one. Exact type matches are made first, then family matches.
 * - A second finding for a barrier that is already matched is a duplicate. It is neither
 *   a true positive nor a false positive (it does not hurt precision).
 */
import type { Barrier, BarrierType, Finding, Symptom } from '@earshot/core';

export const BARRIER_FAMILIES = [
  'focus',
  'operable',
  'name',
  'announce',
  'structure',
  'captcha',
  'entry',
  'unknown',
] as const;
export type BarrierFamily = (typeof BARRIER_FAMILIES)[number];

/** Each barrier type belongs to one family of "what a screen-reader user notices". */
export const BARRIER_FAMILY: Readonly<Record<BarrierType, BarrierFamily>> = {
  focus_trap: 'focus',
  modal_no_focus: 'focus',
  infinite_scroll: 'focus',
  div_as_button: 'operable',
  custom_select_no_aria: 'operable',
  date_picker_mouse_only: 'operable',
  auto_moving_content: 'structure',
  unlabeled_input: 'name',
  icon_button_no_name: 'name',
  label_mismatch: 'name',
  unannounced_error: 'announce',
  unannounced_status: 'announce',
  missing_headings: 'structure',
  wrong_reading_order: 'structure',
  image_captcha: 'captcha',
  redundant_entry: 'entry',
  unknown: 'unknown',
};

/** For findings with type `unknown`: which families the symptom points to. */
export const SYMPTOM_FAMILIES: Readonly<Partial<Record<Symptom, readonly BarrierFamily[]>>> = {
  silent_control: ['operable', 'name'],
  possible_focus_trap: ['focus'],
  false_completion: ['announce'],
};

/** Families a finding can match in `family` mode. */
export function findingFamilies(f: Pick<Finding, 'barrierType' | 'symptom'>): BarrierFamily[] {
  if (f.barrierType !== 'unknown') return [BARRIER_FAMILY[f.barrierType]];
  return [...(SYMPTOM_FAMILIES[f.symptom] ?? [])];
}

export type MatchMode = 'exact' | 'family';

export interface MatchOptions {
  /** Default `family`. */
  mode?: MatchMode;
  /** Extra steps allowed around a barrier's `stepWindow`. Default 3. */
  stepTolerance?: number;
  /** Ignore `stepWindow` (for static tools such as axe). Default false. */
  ignoreLocation?: boolean;
}

export interface MatchResult {
  tp: number;
  fp: number;
  fn: number;
  /** Findings that matched no barrier and no already-matched barrier. */
  duplicates: number;
  /** Same order as the barriers: was it found? */
  barrierFound: boolean[];
  /** Same order as the findings: `tp`, `duplicate` or `fp`. */
  findingLabels: ('tp' | 'duplicate' | 'fp')[];
}

type Pick2 = Pick<Finding, 'barrierType' | 'symptom' | 'step'>;

function inWindow(b: Barrier, f: Pick2, opts: Required<MatchOptions>): boolean {
  if (opts.ignoreLocation || b.stepWindow === undefined) return true;
  const [from, to] = b.stepWindow;
  return f.step >= from - opts.stepTolerance && f.step <= to + opts.stepTolerance;
}

function sameType(b: Barrier, f: Pick2): boolean {
  return b.type === f.barrierType;
}

function sameFamily(b: Barrier, f: Pick2): boolean {
  return findingFamilies(f).includes(BARRIER_FAMILY[b.type]);
}

export function matchFindings(
  barriers: readonly Barrier[],
  findings: readonly Pick2[],
  options: MatchOptions = {},
): MatchResult {
  const opts: Required<MatchOptions> = {
    mode: options.mode ?? 'family',
    stepTolerance: options.stepTolerance ?? 3,
    ignoreLocation: options.ignoreLocation ?? false,
  };
  const barrierFound = barriers.map(() => false);
  const labels: (MatchResult['findingLabels'][number] | undefined)[] = findings.map(
    () => undefined,
  );
  // Earlier findings get the first chance to match.
  const order = findings.map((_, i) => i).sort((a, b) => findings[a]!.step - findings[b]!.step);

  const tests = opts.mode === 'family' ? [sameType, sameFamily] : [sameType];
  for (const test of tests) {
    for (const fi of order) {
      if (labels[fi] !== undefined) continue;
      const f = findings[fi]!;
      const bi = barriers.findIndex(
        (b, i) => !barrierFound[i] && test(b, f) && inWindow(b, f, opts),
      );
      if (bi >= 0) {
        barrierFound[bi] = true;
        labels[fi] = 'tp';
      }
    }
  }
  // A finding that fits an already-found barrier is a duplicate, not a false positive.
  for (const fi of order) {
    if (labels[fi] !== undefined) continue;
    const f = findings[fi]!;
    const fits = barriers.some((b) => tests.some((t) => t(b, f)) && inWindow(b, f, opts));
    labels[fi] = fits ? 'duplicate' : 'fp';
  }
  const findingLabels = labels.map((l) => l ?? 'fp');
  return {
    tp: findingLabels.filter((l) => l === 'tp').length,
    fp: findingLabels.filter((l) => l === 'fp').length,
    fn: barrierFound.filter((found) => !found).length,
    duplicates: findingLabels.filter((l) => l === 'duplicate').length,
    barrierFound,
    findingLabels,
  };
}
