/**
 * Scripted "accessible path" walkers, one per flow.
 *
 * A walker finds controls ONLY by accessible role + name or by label (what assistive tech
 * gets), focuses them and uses the KEYBOARD (no mouse clicks). If a control has no name,
 * no role or no keyboard support, the walker fails. So a walker run checks the fixtures:
 * every clean variant must pass, and most blocking variants must fail.
 *
 * Walkers cannot hear (live regions) or judge focus order, so some barrier variants still
 * pass. Those are listed in `WALKER_EXPECT_OVERRIDES` with the reason.
 */
import { FLOWS, caseId, isCompletable } from './catalogue.ts';

export type WalkRole = 'button' | 'link' | 'radio' | 'tab' | 'switch';

export type WalkStep = { optional?: boolean } & (
  | { fill: string; value: string }
  | { press: WalkRole; name: string; key?: 'Enter' | ' ' }
  | { key: 'Enter' | ' ' | 'ArrowDown' | 'ArrowUp' | 'Escape' | 'Tab' }
  | { wait: number }
);

export const WALKERS: Readonly<Record<string, readonly WalkStep[]>> = {
  signup: [
    { fill: 'Full name', value: 'Sam Tester' },
    { fill: 'Email', value: 'sam@example.com' },
    { fill: 'Password', value: 'Sunflower-River-42' },
    { press: 'button', name: 'Create account' },
  ],
  login: [
    { fill: 'Email', value: 'sam@example.com' },
    { fill: 'Password', value: 'Sunflower-River-42' },
    { press: 'button', name: 'Sign in' },
  ],
  search: [
    { fill: 'Search products', value: 'rain jacket' },
    { press: 'button', name: 'Search' },
    { press: 'link', name: 'Rain jacket' },
  ],
  'add-to-cart': [
    { press: 'button', name: 'Add Blue mug to cart' },
    { press: 'link', name: 'Cart (1 item)' },
  ],
  checkout: [
    { fill: 'Full name', value: 'Sam Tester' },
    { fill: 'Street and number', value: 'Main Street 5' },
    { fill: 'Postcode', value: '10115' },
    { fill: 'Billing street and number', value: 'Main Street 5', optional: true },
    { fill: 'Billing postcode', value: '10115', optional: true },
    { press: 'button', name: 'Place order' },
  ],
  contact: [
    { fill: 'Your name', value: 'Sam Tester' },
    { fill: 'Your email', value: 'sam@example.com' },
    { fill: 'Message', value: 'When do you deliver to Berlin?' },
    { press: 'button', name: 'Send message' },
  ],
  newsletter: [
    { fill: 'Email address', value: 'sam@example.com' },
    { press: 'button', name: 'Subscribe' },
  ],
  'filter-list': [
    { press: 'radio', name: 'Garden', key: ' ' },
    { press: 'link', name: 'Watering can' },
  ],
  'modal-confirm': [
    { press: 'button', name: 'Cancel subscription' },
    { press: 'button', name: 'Yes, cancel' },
  ],
  'date-picker': [
    { fill: 'Appointment date', value: '2027-03-14' },
    { press: 'button', name: 'Book appointment' },
  ],
  'custom-select': [
    { press: 'button', name: 'Delivery method Standard' },
    { key: 'ArrowDown' },
    { key: 'Enter' },
    { press: 'button', name: 'Continue' },
  ],
  tabs: [{ press: 'tab', name: 'Billing' }],
  accordion: [{ press: 'button', name: 'How many days do I have to return an item?' }],
  pagination: [
    { press: 'button', name: 'Next page' },
    { press: 'button', name: 'Next page' },
    { press: 'link', name: 'Oak shelf' },
  ],
  'cookie-banner': [{ press: 'button', name: 'Reject optional cookies' }],
  'password-reset': [
    { fill: 'Email address', value: 'sam@example.com' },
    { press: 'button', name: 'Send reset link' },
  ],
  'multi-step': [
    { fill: 'Full name', value: 'Sam Tester' },
    { fill: 'Email', value: 'sam@example.com' },
    { press: 'button', name: 'Next step' },
    { fill: 'Street and number', value: 'Main Street 5' },
    { press: 'button', name: 'Next step' },
    { fill: 'Email (again)', value: 'sam@example.com', optional: true },
    { press: 'button', name: 'Send application' },
  ],
  upload: [
    { press: 'radio', name: 'passport-scan.pdf', key: ' ' },
    { press: 'button', name: 'Upload selected file' },
    { wait: 700 },
    { press: 'button', name: 'Submit documents' },
  ],
  'settings-toggle': [
    { press: 'switch', name: 'Email notifications', key: ' ' },
    { press: 'button', name: 'Save settings' },
  ],
  'delete-confirm': [
    { press: 'button', name: 'Delete Old flat' },
    { press: 'button', name: 'Delete address' },
  ],
  carousel: [
    { press: 'button', name: 'Next slide' },
    { press: 'button', name: 'Next slide' },
  ],
};

export type WalkerExpectation = 'pass' | 'fail' | 'skip';

/** Cases where the walker result differs from "clean and degrading pass, blocking fails". */
export const WALKER_EXPECT_OVERRIDES: Readonly<
  Record<string, { expect: WalkerExpectation; reason: string }>
> = {
  'login--label-mismatch': {
    expect: 'fail',
    reason: 'The walker uses the visible label, like a voice-control user; the name differs.',
  },
  'settings-toggle--label-mismatch': {
    expect: 'fail',
    reason: 'The walker uses the visible label, like a voice-control user; the name differs.',
  },
  'signup--unannounced-error': {
    expect: 'pass',
    reason: 'The walker types the strong password at once, so the error never shows.',
  },
  'checkout--unannounced-error': {
    expect: 'pass',
    reason: 'The walker types the corrected postcode at once, so the error never shows.',
  },
  'modal-confirm--modal-no-focus': {
    expect: 'pass',
    reason: 'The walker jumps to the button by name; it does not check where focus went.',
  },
  'delete-confirm--modal-no-focus': {
    expect: 'pass',
    reason: 'The walker jumps to the button by name; it does not check where focus went.',
  },
  'cookie-banner--modal-no-focus': {
    expect: 'pass',
    reason: 'The walker jumps to the button by name; it does not check where focus went.',
  },
  'carousel--auto-advance': {
    expect: 'skip',
    reason: 'Timing: the slide may change while the walker checks the text.',
  },
};

export interface WalkerCase {
  caseId: string;
  flow: string;
  variant: string;
  successText: string;
  steps: readonly WalkStep[];
  expect: WalkerExpectation;
  reason?: string;
}

/** Every case with its walker and expected walker result. */
export function walkerCases(): WalkerCase[] {
  return FLOWS.flatMap((f) =>
    f.variants.map((v) => {
      const id = caseId(f.id, v.name);
      const override = WALKER_EXPECT_OVERRIDES[id];
      const steps = WALKERS[f.id];
      if (!steps) throw new Error(`fixtures: no walker for flow "${f.id}"`);
      const wc: WalkerCase = {
        caseId: id,
        flow: f.id,
        variant: v.name,
        successText: f.successText,
        steps,
        expect: override?.expect ?? (isCompletable(v) ? 'pass' : 'fail'),
      };
      if (override) wc.reason = override.reason;
      return wc;
    }),
  );
}
