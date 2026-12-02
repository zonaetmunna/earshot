import type { BarrierType, Symptom } from '../types.ts';

export interface BarrierInfo {
  /** Short human title for tables. */
  title: string;
  /** Default plain-English cause, used when no diagnoser text is available. */
  cause: string;
  /** Hand-written fix hint. */
  fixHint: string;
  /** Extra links (ARIA Authoring Practices patterns). */
  links: readonly string[];
}

const APG = 'https://www.w3.org/WAI/ARIA/apg/patterns/';

/** Fixed table: barrier type -> title, cause, fix hint, links. Written by hand, never by the LLM. */
export const BARRIER_INFO: Readonly<Record<BarrierType, BarrierInfo>> = {
  focus_trap: {
    title: 'Focus trap',
    cause: 'Keyboard focus moved around a small group of items and could not leave it.',
    fixHint:
      'Let Tab and Shift+Tab leave the component. If it is a dialog, close it with Escape and return focus to the control that opened it.',
    links: [`${APG}dialog-modal/`],
  },
  div_as_button: {
    title: 'Control is not a button',
    cause:
      'A control that acts like a button was not announced as one and did not react to the keyboard.',
    fixHint:
      'Use a real <button> element. If you cannot, add role="button", tabindex="0" and handle Enter and Space.',
    links: [`${APG}button/`],
  },
  unlabeled_input: {
    title: 'Unlabeled input',
    cause: 'A form field was announced without a name, so the user cannot tell what to type.',
    fixHint:
      'Give every field a visible <label for="...">, or aria-labelledby that points to visible text.',
    links: [],
  },
  unannounced_error: {
    title: 'Unannounced error',
    cause: 'After submitting, an error appeared on the page, but the screen reader said nothing.',
    fixHint:
      'Put the message in an element with role="alert", or move focus to the first invalid field and link the message with aria-describedby.',
    links: [],
  },
  unannounced_status: {
    title: 'Unannounced status',
    cause:
      'A status message (for example "Added to cart") changed on screen but was not announced.',
    fixHint:
      'Put status text in a live region (role="status" or aria-live="polite") that exists before the change.',
    links: [],
  },
  missing_headings: {
    title: 'Missing headings',
    cause: 'The page has few or no headings, so the user cannot jump to the right part.',
    fixHint: 'Mark section titles as real headings (<h1> to <h6>) in a logical order.',
    links: [],
  },
  modal_no_focus: {
    title: 'Dialog does not get focus',
    cause: 'A dialog opened, but focus stayed behind it, so the user did not know it was there.',
    fixHint:
      'Move focus into the dialog when it opens, use role="dialog" with aria-modal="true" and a name, and return focus on close.',
    links: [`${APG}dialog-modal/`],
  },
  custom_select_no_aria: {
    title: 'Custom select without roles',
    cause: 'A custom dropdown did not announce its role, state or options.',
    fixHint:
      'Use a native <select>, or follow the ARIA combobox / listbox pattern with aria-expanded and option roles.',
    links: [`${APG}combobox/`, `${APG}listbox/`],
  },
  image_captcha: {
    title: 'Image CAPTCHA',
    cause: 'The flow needs the user to read an image, which a screen reader cannot do.',
    fixHint:
      'Offer a method that does not need a cognitive or visual test, for example email link or passkey.',
    links: [],
  },
  infinite_scroll: {
    title: 'Infinite scroll',
    cause:
      'New content kept loading, so the user could not reach the end of the page or the footer.',
    fixHint: 'Add a "Load more" button, or keep important links before the loading list.',
    links: [],
  },
  icon_button_no_name: {
    title: 'Icon button without a name',
    cause: 'A button was announced only as "button", with no name.',
    fixHint: 'Add an accessible name: visible text, aria-label, or a visually hidden text span.',
    links: [`${APG}button/`],
  },
  wrong_reading_order: {
    title: 'Wrong reading order',
    cause: 'The screen reader read parts of the page in an order that did not make sense.',
    fixHint: 'Make the DOM order match the visual order. Avoid CSS order and positive tabindex.',
    links: [],
  },
  label_mismatch: {
    title: 'Label does not match',
    cause: 'The spoken name of a control is different from the text shown on screen.',
    fixHint: 'Make the accessible name start with the visible label text.',
    links: [],
  },
  redundant_entry: {
    title: 'Redundant entry',
    cause: 'The flow asked the user to type information they had already given.',
    fixHint: 'Fill in known values automatically, or offer a "same as before" option.',
    links: [],
  },
  date_picker_mouse_only: {
    title: 'Mouse-only date picker',
    cause: 'The date picker could not be used with the keyboard.',
    fixHint:
      'Allow typing the date in a text field, or follow the ARIA date picker dialog pattern.',
    links: [`${APG}dialog-modal/examples/datepicker-dialog/`],
  },
  auto_moving_content: {
    title: 'Content moves on its own',
    cause: 'Content changed by itself (for example a carousel) with no way to pause it.',
    fixHint:
      'Do not auto-advance, or add a pause button and stop the movement while the user is inside it.',
    links: [`${APG}carousel/`],
  },
  unknown: {
    title: 'Unknown barrier',
    cause: 'The journey stopped here, but the exact cause is not clear.',
    fixHint: 'Test this step by hand with a screen reader (NVDA or VoiceOver) to find the cause.',
    links: [],
  },
};

/**
 * When no diagnoser ran, this is our best guess of the cause for a symptom.
 * Confidence is always `low` for these guesses.
 * `undefined` means the symptom is not an accessibility finding (budget, time, safety).
 */
export const SYMPTOM_GUESS: Readonly<Record<Symptom, BarrierType | undefined>> = {
  budget_exhausted: undefined,
  timeout: undefined,
  blocked_by_safety: undefined,
  loop: 'unknown',
  possible_focus_trap: 'focus_trap',
  no_progress: 'unknown',
  silent_control: 'div_as_button',
  agent_gave_up: 'unknown',
  false_completion: 'unannounced_error',
};

export const SYMPTOM_LABEL: Readonly<Record<Symptom, string>> = {
  budget_exhausted: 'Step or request budget used up',
  timeout: 'Time limit reached',
  loop: 'Went in a loop',
  possible_focus_trap: 'Possible focus trap',
  no_progress: 'No progress',
  silent_control: 'Control did nothing',
  agent_gave_up: 'Agent gave up',
  false_completion: 'Said done, but the goal was not reached',
  blocked_by_safety: 'Blocked by a safety rule',
};
