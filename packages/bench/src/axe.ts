/**
 * axe-core baseline: turn axe violations into findings, so axe is scored like the agent.
 *
 * Only rules that map to a barrier type count. Other violations are kept apart
 * ("unmapped") and reported, but they are not scored: they are real issues that our
 * barrier list does not name, so counting them as false positives would be unfair to axe.
 */
import {
  BARRIER_WCAG,
  type AxeViolationSummary,
  type BarrierType,
  type Confidence,
  type Finding,
} from '@earshot/core';

/** axe rule id to barrier type. Rules not listed here are "unmapped". */
export const AXE_RULE_BARRIER: Readonly<Record<string, BarrierType>> = {
  label: 'unlabeled_input',
  'label-title-only': 'unlabeled_input',
  'select-name': 'unlabeled_input',
  'aria-input-field-name': 'unlabeled_input',
  'aria-toggle-field-name': 'unlabeled_input',
  'button-name': 'icon_button_no_name',
  'input-button-name': 'icon_button_no_name',
  'link-name': 'icon_button_no_name',
  'svg-img-alt': 'icon_button_no_name',
  'page-has-heading-one': 'missing_headings',
  'heading-order': 'missing_headings',
  'empty-heading': 'missing_headings',
  'aria-required-children': 'custom_select_no_aria',
  'aria-required-parent': 'custom_select_no_aria',
  'label-content-name-mismatch': 'label_mismatch',
  'scrollable-region-focusable': 'infinite_scroll',
  'focus-order-semantics': 'div_as_button',
};

/** Experimental axe rules we switch on, so axe gets a fair chance on our barriers. */
export const AXE_EXTRA_RULES = ['label-content-name-mismatch', 'focus-order-semantics'] as const;

function confidenceOf(impact: AxeViolationSummary['impact']): Confidence {
  if (impact === 'critical' || impact === 'serious') return 'high';
  if (impact === 'moderate') return 'medium';
  return 'low';
}

export interface AxeFindings {
  findings: Finding[];
  unmapped: AxeViolationSummary[];
}

/** One finding per mapped axe rule. Step is 0: axe looks at a page, not a journey. */
export function axeToFindings(violations: readonly AxeViolationSummary[]): AxeFindings {
  const findings: Finding[] = [];
  const unmapped: AxeViolationSummary[] = [];
  for (const v of violations) {
    const type = AXE_RULE_BARRIER[v.id];
    if (type === undefined) {
      unmapped.push(v);
      continue;
    }
    findings.push({
      barrierType: type,
      // TODO(contract): core has no symptom for static checks; `no_progress` is a stand-in.
      symptom: 'no_progress',
      step: 0,
      confidence: confidenceOf(v.impact),
      wcag: [...BARRIER_WCAG[type]],
      cause: `axe-core rule "${v.id}": ${v.help}`,
      fixHint: `Fix the elements axe lists for rule "${v.id}".`,
      evidence: { transcript: [], diagnoser: { axe: [v] } },
      links: [],
    });
  }
  return { findings, unmapped };
}
