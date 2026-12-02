/**
 * Rule-based diagnoser (DESIGN.md 5.4). Symptom + DOM evidence -> barrier type.
 * WCAG criteria come from the fixed table `BARRIER_WCAG`; nothing here invents them.
 * Confidence is at most `medium`: only the repeat vote (agent side) makes it `high`.
 */
import { BARRIER_WCAG } from '../types.ts';
import type {
  AgentStep,
  BarrierType,
  Confidence,
  DiagnoseInput,
  Diagnoser,
  Finding,
  Symptom,
  WcagCriterion,
} from '../types.ts';
import { toDiagnoserEvidence } from './inspector.ts';
import type { FailureEvidence } from './inspector.ts';

export interface Classification {
  barrierType: BarrierType;
  confidence: Confidence;
  cause: string;
}

/** Hand-written fix hints per barrier type. */
export const FIX_HINTS: Readonly<Record<BarrierType, string>> = {
  focus_trap: 'Let Tab and Escape move focus out of the widget.',
  div_as_button:
    'Use a real <button>, or add role="button", tabindex="0" and Enter/Space handlers.',
  unlabeled_input: 'Give the field a visible <label for> or aria-labelledby.',
  unannounced_error:
    'Link the error with aria-describedby or aria-errormessage and announce it (role="alert" or move focus).',
  unannounced_status: 'Put status messages in a role="status" (aria-live="polite") region.',
  missing_headings: 'Mark section titles as real headings (h1 to h6) in a logical order.',
  modal_no_focus: 'Move focus into the dialog when it opens, and back when it closes.',
  custom_select_no_aria: 'Use a native <select>, or follow the ARIA combobox/listbox pattern.',
  image_captcha:
    'Offer a non-image check (for example email or a passkey), not only an image puzzle.',
  infinite_scroll: 'Add a "Load more" button or pagination that works with the keyboard.',
  icon_button_no_name:
    'Give the icon button an accessible name (aria-label or visually hidden text).',
  wrong_reading_order: 'Make the DOM order match the visual order.',
  label_mismatch: 'Make the accessible name start with the visible label text.',
  redundant_entry: 'Fill in data the user already entered, or let them select it.',
  date_picker_mouse_only: 'Allow typing the date, or make the picker work with arrow keys.',
  auto_moving_content:
    'Do not move content on its own, or add a pause button. Stop the movement while it has focus.',
  unknown: 'Review this step by hand with a screen reader.',
};

const WCAG_SLUGS: Readonly<Record<WcagCriterion, string>> = {
  '1.1.1': 'non-text-content',
  '1.3.1': 'info-and-relationships',
  '1.3.2': 'meaningful-sequence',
  '2.1.1': 'keyboard',
  '2.1.2': 'no-keyboard-trap',
  '2.4.1': 'bypass-blocks',
  '2.4.2': 'page-titled',
  '2.4.3': 'focus-order',
  '2.4.4': 'link-purpose-in-context',
  '2.4.6': 'headings-and-labels',
  '2.5.3': 'label-in-name',
  '3.2.2': 'on-input',
  '3.3.1': 'error-identification',
  '3.3.2': 'labels-or-instructions',
  '3.3.3': 'error-suggestion',
  '3.3.7': 'redundant-entry',
  '3.3.8': 'accessible-authentication-minimum',
  '2.2.2': 'pause-stop-hide',
  '4.1.2': 'name-role-value',
  '4.1.3': 'status-messages',
};

/** W3C "Understanding" page for one criterion. */
export function wcagLink(sc: WcagCriterion): string {
  return `https://www.w3.org/WAI/WCAG22/Understanding/${WCAG_SLUGS[sc]}.html`;
}

/** Pick the most likely barrier type. Pure, so it is easy to test. */
export function classifyBarrier(symptom: Symptom, e: FailureEvidence): Classification {
  const axeIds = new Set(e.axe.map((v) => v.id));
  const c = e.cursor;
  const fakeButton = c !== null && c.looksClickable && !c.nativeInteractive && c.role === null;
  const namelessButton =
    c !== null && (c.tag === 'button' || c.role === 'button') && c.name.length === 0;

  if (symptom === 'possible_focus_trap') {
    return {
      barrierType: 'focus_trap',
      confidence: 'medium',
      cause: 'Focus stays inside a small set of items.',
    };
  }
  if (fakeButton) {
    return {
      barrierType: 'div_as_button',
      confidence: symptom === 'silent_control' ? 'medium' : 'low',
      cause: `A clickable <${c.tag}> is not a button, so it has no role and may not work with the keyboard.`,
    };
  }
  if (namelessButton || (symptom === 'silent_control' && axeIds.has('button-name'))) {
    return {
      barrierType: 'icon_button_no_name',
      confidence: 'medium',
      cause: 'A button has no accessible name.',
    };
  }
  if (e.page.openDialogs > 0 && !e.page.focusInsideDialog) {
    return {
      barrierType: 'modal_no_focus',
      confidence: 'medium',
      cause: 'A dialog opened but focus stayed behind it.',
    };
  }
  // Page-level evidence. An agent that cannot fill a field, find a control or press a
  // button often ends with a vague symptom; the page facts say which barrier is likely.
  if (axeIds.has('label') || e.page.unlabeledFields > 0) {
    return {
      barrierType: 'unlabeled_input',
      confidence: 'medium',
      cause: 'A form field has no label, so the screen reader cannot say what to type.',
    };
  }
  if (axeIds.has('button-name')) {
    return {
      barrierType: 'icon_button_no_name',
      confidence: 'medium',
      cause: 'A button has no accessible name.',
    };
  }
  if (e.page.fakeButtons > 0) {
    return {
      barrierType: 'div_as_button',
      confidence: 'low',
      cause:
        'Something on the page looks clickable but is not a button or link, so the screen reader does not offer it as a control.',
    };
  }
  if (symptom === 'false_completion') {
    if (e.page.invalidFields > 0) {
      return {
        barrierType: 'unannounced_error',
        confidence: e.page.liveRegions === 0 ? 'medium' : 'low',
        cause: 'The form has errors, but the screen reader did not announce them.',
      };
    }
    return {
      barrierType: 'unannounced_status',
      confidence: 'low',
      cause: 'The agent believed the task was done, but the page did not confirm it in speech.',
    };
  }
  if (e.page.headings === 0 || axeIds.has('page-has-heading-one')) {
    return {
      barrierType: 'missing_headings',
      confidence: 'low',
      cause: 'The page has no real headings to navigate by.',
    };
  }
  return { barrierType: 'unknown', confidence: 'low', cause: 'No rule matched the evidence.' };
}

/** Transcript lines around the stuck step, for the finding's evidence. */
export function transcriptAround(
  steps: readonly AgentStep[],
  stuckStep: number,
  before = 3,
  after = 1,
): string[] {
  return steps
    .filter((s) => s.n >= stuckStep - before && s.n <= stuckStep + after)
    .map((s) => `#${s.n} ${s.action.name} -> ${s.observation.spoken.join(' | ') || '(silence)'}`);
}

/** Build one finding from a classification and the evidence. */
export function buildFinding(input: DiagnoseInput, e: FailureEvidence): Finding {
  const cls = classifyBarrier(input.symptom, e);
  const wcag = [...BARRIER_WCAG[cls.barrierType]];
  return {
    barrierType: cls.barrierType,
    symptom: input.symptom,
    step: Math.max(0, input.stuckStep),
    confidence: cls.confidence,
    wcag,
    cause: cls.cause,
    fixHint: FIX_HINTS[cls.barrierType],
    evidence: {
      transcript: transcriptAround(input.steps, input.stuckStep),
      diagnoser: toDiagnoserEvidence(e),
    },
    links: wcag.map(wcagLink),
  };
}

/** Anything that can give failure evidence (the Playwright session does). */
export interface EvidenceSource {
  collectFailureEvidence(reason: string): Promise<FailureEvidence>;
}

/** Diagnoser bound to one session. Call it only after the journey has failed. */
export function createRuleDiagnoser(source: EvidenceSource): Diagnoser {
  return {
    async diagnose(input: DiagnoseInput): Promise<Finding[]> {
      const evidence = await source.collectFailureEvidence(input.symptom);
      return [buildFinding(input, evidence)];
    },
  };
}
