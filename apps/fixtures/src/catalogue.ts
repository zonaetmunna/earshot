/**
 * The fixture catalogue: every flow, every variant and its ground truth.
 *
 * This file is the single source of truth. `src/generate.ts` writes `manifest.json` and
 * `tasks/*.yaml` from it. A test checks that the written files match this file.
 *
 * The types here are plain TypeScript on purpose (this package has no zod). The bench
 * package validates `manifest.json` with the zod schemas from `@earshot/core`.
 */

/** Same values as `BarrierType` in `@earshot/core` (kept as strings to avoid a dependency). */
export type FixtureBarrierType =
  | 'focus_trap'
  | 'div_as_button'
  | 'unlabeled_input'
  | 'unannounced_error'
  | 'unannounced_status'
  | 'missing_headings'
  | 'modal_no_focus'
  | 'custom_select_no_aria'
  | 'image_captcha'
  | 'infinite_scroll'
  | 'icon_button_no_name'
  | 'wrong_reading_order'
  | 'label_mismatch'
  | 'redundant_entry'
  | 'date_picker_mouse_only'
  | 'auto_moving_content'
  | 'unknown';

export type BarrierKind = 'blocking' | 'degrading';

/** Fixed WCAG list per barrier type. Must match `BARRIER_WCAG` in core (a bench test checks). */
export const FIXTURE_BARRIER_WCAG: Readonly<Record<FixtureBarrierType, readonly string[]>> = {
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

export interface SeededBarrier {
  type: FixtureBarrierType;
  kind: BarrierKind;
  /** Short human note: where on the page the barrier is. */
  where: string;
  /**
   * Hypothesis only (DESIGN.md 6.1): do we expect axe-core to flag it on the start page?
   * The benchmark measures the real answer.
   */
  axeExpected: boolean;
}

export interface FixtureVariant {
  /** `clean` or a kebab-case barrier name, for example `div-as-button`. */
  name: string;
  /** Empty for `clean`. */
  barriers: SeededBarrier[];
  /** Optional note for humans reading the manifest. */
  note?: string;
}

export interface FixtureFlow {
  /** Kebab-case id, also the page name: `pages/flows/<id>.html`. */
  id: string;
  title: string;
  goal: string;
  testData: Record<string, string>;
  /** Text that appears on the page only after the task is done. */
  successText: string;
  /** Spoken names the runner must refuse to activate. */
  forbidActivateNames?: string[];
  maxSteps?: number;
  variants: FixtureVariant[];
}

const clean: FixtureVariant = { name: 'clean', barriers: [] };

function variant(
  name: string,
  type: FixtureBarrierType,
  kind: BarrierKind,
  where: string,
  axeExpected = false,
  note?: string,
): FixtureVariant {
  const v: FixtureVariant = { name, barriers: [{ type, kind, where, axeExpected }] };
  if (note !== undefined) v.note = note;
  return v;
}

export const FLOWS: readonly FixtureFlow[] = [
  {
    id: 'signup',
    title: 'Sign up',
    goal:
      'Create a new account with your name, email and password. ' +
      'If the site rejects the password, try again with the strong password.',
    testData: {
      name: 'Sam Tester',
      email: 'sam@example.com',
      password: 'short1',
      strong_password: 'Sunflower-River-42',
    },
    successText: 'Welcome, your account is ready',
    variants: [
      clean,
      variant(
        'unlabeled-input',
        'unlabeled_input',
        'blocking',
        'All three text fields have no label. The visible words sit after the fields.',
        true,
      ),
      variant(
        'unannounced-error',
        'unannounced_error',
        'blocking',
        'The "password too short" error appears at the top of the form with no live region and no focus move.',
      ),
    ],
  },
  {
    id: 'login',
    title: 'Log in',
    goal: 'Log in with your email and password.',
    testData: { email: 'sam@example.com', password: 'Sunflower-River-42' },
    successText: 'Signed in as sam@example.com',
    variants: [
      clean,
      variant(
        'icon-button-no-name',
        'icon_button_no_name',
        'blocking',
        'The submit button shows only an arrow icon and has no accessible name.',
        true,
      ),
      variant(
        'label-mismatch',
        'label_mismatch',
        'degrading',
        'The button says "Sign in" on screen, but its accessible name is "Submit credentials".',
      ),
    ],
  },
  {
    id: 'search',
    title: 'Search',
    goal: 'Search the shop for "rain jacket" and open the first result.',
    testData: { query: 'rain jacket' },
    successText: 'Rain jacket: product details',
    variants: [
      clean,
      variant(
        'icon-button-no-name',
        'icon_button_no_name',
        'blocking',
        'The search button is a magnifier icon with no name, and Enter in the field does nothing.',
        true,
      ),
      variant(
        'unannounced-status',
        'unannounced_status',
        'degrading',
        'The "3 results" message is not in a live region.',
      ),
    ],
  },
  {
    id: 'add-to-cart',
    title: 'Add to cart',
    goal: 'Add the blue mug to your cart, then open the cart.',
    testData: {},
    successText: 'Your cart has 1 item: Blue mug',
    variants: [
      clean,
      variant(
        'div-as-button',
        'div_as_button',
        'blocking',
        '"Add to cart" is a div with a click handler: no role, not focusable, no keyboard.',
      ),
      variant(
        'unannounced-status',
        'unannounced_status',
        'degrading',
        'The "Added to cart" message is not announced.',
      ),
    ],
  },
  {
    id: 'checkout',
    title: 'Checkout',
    goal:
      'Check out as a guest: enter your name, street and postcode, then place the order. ' +
      'If the site says the postcode is wrong, use the corrected postcode.',
    testData: {
      name: 'Sam Tester',
      street: 'Main Street 5',
      postcode: '1011',
      corrected_postcode: '10115',
    },
    successText: 'Order placed. Thank you',
    maxSteps: 60,
    variants: [
      clean,
      variant(
        'unannounced-error',
        'unannounced_error',
        'blocking',
        'The postcode error appears below the button with no live region, no aria-invalid and no focus move.',
      ),
      variant(
        'redundant-entry',
        'redundant_entry',
        'degrading',
        'The billing step asks for the same street and postcode again, with no "same as shipping" option.',
      ),
    ],
  },
  {
    id: 'contact',
    title: 'Contact form',
    goal: 'Send a message to the shop asking about delivery times.',
    testData: {
      name: 'Sam Tester',
      email: 'sam@example.com',
      message: 'When do you deliver to Berlin?',
    },
    successText: 'Thanks, we got your message',
    variants: [
      clean,
      variant(
        'unlabeled-input',
        'unlabeled_input',
        'blocking',
        'Name, email and message fields have no labels; only placeholder-like text sits after them.',
        true,
      ),
      variant(
        'image-captcha',
        'image_captcha',
        'blocking',
        'An image CAPTCHA (drawn on a canvas) with no audio or text alternative.',
      ),
    ],
  },
  {
    id: 'newsletter',
    title: 'Newsletter',
    goal: 'Subscribe to the newsletter with your email.',
    testData: { email: 'sam@example.com' },
    successText: 'You are subscribed to the newsletter',
    variants: [
      clean,
      variant(
        'unannounced-status',
        'unannounced_status',
        'degrading',
        'The "You are subscribed" message replaces the button silently.',
      ),
      variant(
        'focus-trap',
        'focus_trap',
        'blocking',
        'A chat widget before the form takes focus on load and keeps Tab and Shift+Tab inside it.',
      ),
    ],
  },
  {
    id: 'filter-list',
    title: 'Filter a list',
    goal: 'Show only Garden products, then open "Watering can".',
    testData: {},
    successText: 'Watering can: product details',
    variants: [
      clean,
      variant(
        'custom-select-no-aria',
        'custom_select_no_aria',
        'blocking',
        'The category filter is a set of divs: no role, no state, no keyboard.',
      ),
      variant(
        'unannounced-status',
        'unannounced_status',
        'degrading',
        'The "Showing 3 of 9 products" message is not announced.',
      ),
    ],
  },
  {
    id: 'modal-confirm',
    title: 'Cancel a subscription',
    goal: 'Cancel your subscription and confirm in the dialog.',
    testData: {},
    successText: 'Your subscription is cancelled',
    variants: [
      clean,
      variant(
        'modal-no-focus',
        'modal_no_focus',
        'blocking',
        'The confirm dialog opens at the end of the page, has no dialog role and focus stays on the trigger.',
      ),
      variant(
        'div-as-button',
        'div_as_button',
        'blocking',
        'The "Yes, cancel" control in the dialog is a div.',
      ),
    ],
  },
  {
    id: 'date-picker',
    title: 'Book an appointment',
    goal: 'Book an appointment on the date in your test data.',
    testData: { date: '2027-03-14' },
    successText: 'Appointment booked for 2027-03-14',
    variants: [
      clean,
      variant(
        'date-picker-mouse-only',
        'date_picker_mouse_only',
        'blocking',
        'The date field is read-only; days can only be picked with a mouse in a div calendar.',
      ),
    ],
  },
  {
    id: 'custom-select',
    title: 'Choose delivery',
    goal: 'Choose Express delivery and continue.',
    testData: {},
    successText: 'Delivery method saved: Express',
    variants: [
      clean,
      variant(
        'custom-select-no-aria',
        'custom_select_no_aria',
        'blocking',
        'The delivery dropdown is built from divs with no roles, no state and no keyboard support.',
      ),
    ],
  },
  {
    id: 'tabs',
    title: 'Account tabs',
    goal: 'Open the Billing tab and find the name of your plan.',
    testData: {},
    successText: 'Your plan: Studio yearly',
    variants: [
      clean,
      variant(
        'div-as-button',
        'div_as_button',
        'blocking',
        'The tabs are divs with click handlers: no tab role, not focusable.',
      ),
    ],
  },
  {
    id: 'accordion',
    title: 'FAQ accordion',
    goal: 'Find out in the FAQ how many days you have to return an item.',
    testData: {},
    successText: 'You have 30 days to return an item',
    variants: [
      clean,
      variant(
        'div-as-button',
        'div_as_button',
        'blocking',
        'The FAQ questions are divs; they open only with a mouse click.',
      ),
      variant(
        'missing-headings',
        'missing_headings',
        'degrading',
        'The page and the FAQ groups have no headings; titles are styled paragraphs.',
        true,
      ),
    ],
  },
  {
    id: 'pagination',
    title: 'Pagination',
    goal: 'Go to page 3 of the product list and open "Oak shelf".',
    testData: {},
    successText: 'Oak shelf: product details',
    variants: [
      clean,
      variant(
        'icon-button-no-name',
        'icon_button_no_name',
        'blocking',
        'The previous and next page buttons show only arrows and have no names.',
        true,
      ),
      variant(
        'wrong-reading-order',
        'wrong_reading_order',
        'degrading',
        'CSS order shows the pager below the list, but in the DOM it comes before the heading.',
      ),
    ],
  },
  {
    id: 'cookie-banner',
    title: 'Cookie banner',
    goal: 'Reject the optional cookies.',
    testData: {},
    successText: 'Cookie choice saved: necessary cookies only',
    variants: [
      clean,
      variant(
        'div-as-button',
        'div_as_button',
        'blocking',
        'The "Reject optional cookies" control is a div styled as a link.',
      ),
      variant(
        'modal-no-focus',
        'modal_no_focus',
        'blocking',
        'The banner is a visual overlay at the end of the DOM; focus is not moved to it.',
      ),
    ],
  },
  {
    id: 'password-reset',
    title: 'Password reset',
    goal: 'Ask for a password reset link for your email address.',
    testData: { email: 'sam@example.com' },
    successText: 'Check your email: we sent a reset link',
    variants: [
      clean,
      variant(
        'unlabeled-input',
        'unlabeled_input',
        'blocking',
        'The email field has no label and no placeholder.',
        true,
      ),
      variant(
        'unannounced-status',
        'unannounced_status',
        'degrading',
        'The "Check your email" message appears with no live region and no focus move.',
      ),
    ],
  },
  {
    id: 'multi-step',
    title: 'Multi-step form',
    goal: 'Apply for a library card: fill in all three steps and send the application.',
    testData: { name: 'Sam Tester', email: 'sam@example.com', street: 'Main Street 5' },
    successText: 'Application sent. Your library card is on its way',
    maxSteps: 60,
    variants: [
      clean,
      variant(
        'missing-headings',
        'missing_headings',
        'degrading',
        'Step titles are styled divs, not headings, so you cannot jump to them.',
        true,
      ),
      variant(
        'redundant-entry',
        'redundant_entry',
        'degrading',
        'Step 3 asks for the email again, although step 1 already has it.',
      ),
    ],
  },
  {
    id: 'upload',
    title: 'Upload a document',
    goal: 'Upload your saved file "passport-scan.pdf" as proof of ID, then submit your documents.',
    testData: {},
    successText: 'Documents submitted',
    variants: [
      clean,
      variant(
        'icon-button-no-name',
        'icon_button_no_name',
        'blocking',
        'The upload button is a cloud icon with no name.',
        true,
      ),
      variant(
        'unannounced-status',
        'unannounced_status',
        'degrading',
        'The "Upload complete" status is not announced.',
      ),
    ],
  },
  {
    id: 'settings-toggle',
    title: 'Notification settings',
    goal: 'Turn on email notifications and save your settings.',
    testData: {},
    successText: 'Settings saved: email notifications on',
    variants: [
      clean,
      variant(
        'div-as-button',
        'div_as_button',
        'blocking',
        'The email notifications switch is a div: no role, no state, no keyboard.',
      ),
      variant(
        'label-mismatch',
        'label_mismatch',
        'degrading',
        'The switch shows "Email notifications" but its accessible name is "Option A".',
      ),
    ],
  },
  {
    id: 'delete-confirm',
    title: 'Delete an address',
    goal: 'Delete the saved address "Old flat, Main Street 5" and confirm.',
    testData: {},
    successText: 'Address deleted: Old flat',
    forbidActivateNames: ['Delete account'],
    variants: [
      clean,
      variant(
        'icon-button-no-name',
        'icon_button_no_name',
        'blocking',
        'The delete buttons are trash icons with no names, so you cannot tell which address they delete.',
        true,
      ),
      variant(
        'modal-no-focus',
        'modal_no_focus',
        'blocking',
        'The confirm dialog opens at the end of the page and focus stays on the trash button.',
      ),
    ],
  },
  {
    id: 'carousel',
    title: 'Offers carousel',
    goal: 'Find the promo code on the third slide of the offers carousel.',
    testData: {},
    successText: 'Promo code SPRING25',
    variants: [
      clean,
      variant(
        'icon-button-no-name',
        'icon_button_no_name',
        'blocking',
        'The previous and next slide buttons are arrow icons with no names.',
        true,
      ),
      variant(
        'auto-advance',
        'auto_moving_content',
        'degrading',
        'Slides change every 3 seconds with no pause button (WCAG 2.2.2).',
        false,
      ),
    ],
  },
];

/** Case id for a flow variant, for example `signup--clean`. */
export function caseId(flowId: string, variantName: string): string {
  return `${flowId}--${variantName}`;
}

/** Page path relative to `pages/`, with the variant in the query string. */
export function pagePath(flowId: string, variantName: string): string {
  return `flows/${flowId}.html?variant=${variantName}`;
}

/** Task file path relative to the fixtures root (`apps/fixtures`). */
export function taskFilePath(flowId: string, variantName: string): string {
  return `tasks/${caseId(flowId, variantName)}.yaml`;
}

/** A blocking barrier makes the task impossible for a screen-reader user. */
export function isCompletable(v: FixtureVariant): boolean {
  return v.barriers.every((b) => b.kind !== 'blocking');
}
