import { describe, expect, it } from 'vitest';
import type { Barrier } from '@earshot/core';
import { makeFinding } from '../src/fake.ts';
import { findingFamilies, matchFindings } from '../src/match.ts';

const barrier = (type: Barrier['type'], stepWindow?: [number, number]): Barrier => ({
  type,
  kind: 'blocking',
  wcag: [],
  ...(stepWindow ? { stepWindow } : {}),
});

describe('matchFindings', () => {
  it('counts an exact type match as a true positive', () => {
    const m = matchFindings([barrier('div_as_button')], [makeFinding('div_as_button', 4)]);
    expect(m).toMatchObject({ tp: 1, fp: 0, fn: 0, duplicates: 0, barrierFound: [true] });
  });

  it('counts a same-family match in family mode, not in exact mode', () => {
    const findings = [makeFinding('icon_button_no_name', 4)];
    expect(matchFindings([barrier('unlabeled_input')], findings).tp).toBe(1);
    const exact = matchFindings([barrier('unlabeled_input')], findings, { mode: 'exact' });
    expect(exact).toMatchObject({ tp: 0, fp: 1, fn: 1 });
  });

  it('maps an unknown-type finding through its symptom', () => {
    const silent = makeFinding('unknown', 3, 'silent_control');
    expect(findingFamilies(silent)).toEqual(['operable', 'name']);
    expect(matchFindings([barrier('div_as_button')], [silent]).tp).toBe(1);
    const loop = makeFinding('unknown', 3, 'loop');
    expect(matchFindings([barrier('div_as_button')], [loop])).toMatchObject({
      tp: 0,
      fp: 1,
      fn: 1,
    });
  });

  it('matches an unknown barrier only with an unknown finding', () => {
    expect(matchFindings([barrier('unknown')], [makeFinding('unknown', 1, 'loop')]).tp).toBe(1);
    expect(matchFindings([barrier('unknown')], [makeFinding('focus_trap', 1)]).tp).toBe(0);
  });

  it('prefers exact matches over family matches', () => {
    // The family finding comes first by step, but the exact one must win the barrier.
    const m = matchFindings(
      [barrier('div_as_button'), barrier('icon_button_no_name')],
      [makeFinding('custom_select_no_aria', 1), makeFinding('div_as_button', 5)],
    );
    // The custom-select finding fits div_as_button's family, which is already found:
    // a duplicate. It does not fit icon_button_no_name (another family), so that stays missed.
    expect(m).toMatchObject({ tp: 1, fp: 0, fn: 1, duplicates: 1, barrierFound: [true, false] });
    expect(m.findingLabels).toEqual(['duplicate', 'tp']);
  });

  it('treats a second finding for a found barrier as a duplicate, not a false positive', () => {
    const m = matchFindings(
      [barrier('focus_trap')],
      [makeFinding('focus_trap', 3), makeFinding('focus_trap', 9)],
    );
    expect(m).toMatchObject({ tp: 1, fp: 0, fn: 0, duplicates: 1 });
  });

  it('respects the step window with a tolerance', () => {
    const b = [barrier('focus_trap', [10, 12])];
    expect(matchFindings(b, [makeFinding('focus_trap', 7)]).tp).toBe(1);
    expect(matchFindings(b, [makeFinding('focus_trap', 15)]).tp).toBe(1);
    expect(matchFindings(b, [makeFinding('focus_trap', 6)]).tp).toBe(0);
    expect(matchFindings(b, [makeFinding('focus_trap', 6)], { stepTolerance: 4 }).tp).toBe(1);
    expect(matchFindings(b, [makeFinding('focus_trap', 0)], { ignoreLocation: true }).tp).toBe(1);
  });

  it('handles empty inputs', () => {
    expect(matchFindings([], [])).toMatchObject({ tp: 0, fp: 0, fn: 0 });
    expect(matchFindings([barrier('focus_trap')], [])).toMatchObject({ tp: 0, fp: 0, fn: 1 });
    expect(matchFindings([], [makeFinding('focus_trap', 1)])).toMatchObject({
      tp: 0,
      fp: 1,
      fn: 0,
    });
  });
});
