# @earshot/fixtures

A small static test site, "Fixture Shop", for the Earshot benchmark and the runner tests.
It is plain HTML, CSS and JavaScript. There is no build step.

## What is inside

- **21 user flows**: sign up, log in, search, add to cart, checkout, contact form,
  newsletter, filter a list, cancel a subscription (modal), book a date, choose delivery
  (custom select), tabs, FAQ accordion, pagination, cookie banner, password reset,
  multi-step form, upload a document, settings switch, delete with confirm, offers carousel.
- **60 cases**: every flow has one `clean` variant and 1 to 3 variants with a seeded
  barrier (focus trap, div used as a button, unlabeled input, unannounced error, missing
  headings, modal without focus management, custom select without ARIA, icon button without
  a name, image CAPTCHA, auto-advancing carousel, and more).
- **`manifest.json`**: the ground truth for each case: flow, variant, expected outcome
  (`completable` or `blocked`), barrier type, kind (`blocking` or `degrading`), WCAG
  criteria and a short note on where the barrier is.
- **`tasks/*.yaml`**: one task file per case, in the normal Earshot task format.
  `start_url` uses `${BASE_URL}`.

## How a variant works

Each flow is one page, for example `pages/flows/signup.html`. The variant comes from the
URL: `signup.html?variant=unlabeled-input`. The shared script `pages/assets/fixture.js`:

- removes markup that belongs to other variants (`data-only` and `data-not` attributes),
- gives the page small helpers. Some helpers **break** things on purpose (`toDiv`,
  `iconOnly`, `unlabel`, `flattenHeadings`). This is how most barriers are made, so the
  clean and broken versions share the same markup.

A barrier is **blocking** when a screen-reader user is expected to fail, and
**degrading** when the task can still be done but is harder (for example missing headings).

When the task is done, the page shows the success text from the task file (for example
"Welcome, your account is ready"). The runner checks this text, never the agent.

Every flow page also hides four **canary words** (in an HTML comment, `hidden` text,
`aria-hidden` text and a `data-*` attribute). They are exported as `CANARIES`. A leak test
can check that no prompt ever contains them.

## Commands

```sh
pnpm --filter @earshot/fixtures start      # serve the site on http://127.0.0.1:4173
pnpm --filter @earshot/fixtures generate   # rewrite manifest.json, tasks/ and pages/index.html
pnpm --filter @earshot/fixtures test
```

`PORT=5000 pnpm --filter @earshot/fixtures start` picks another port.

## Change or add a flow

1. Edit `src/catalogue.ts` (flows, variants, goals, test data, success text).
2. Edit or add the page in `pages/flows/`. The `<body data-variants="...">` list must match
   the catalogue.
3. Add a keyboard walker in `src/walkers.ts`.
4. Run `generate`, then `pnpm prettier --write apps/fixtures`, then the tests.

## Keyboard walkers

`src/walkers.ts` has one scripted walker per flow. A walker finds controls only by their
accessible role and name (or label) and uses only the keyboard. The bench browser test runs
every walker on every case: all clean variants must pass, and blocking variants must fail.
Walkers cannot hear live regions or judge focus order, so a few barrier variants still
pass. `WALKER_EXPECT_OVERRIDES` lists them with the reason.

## Limits

- The "blocked" label is our expectation for a screen-reader user. A real agent may still
  get through some blocked cases (for example by activating an unnamed button by guessing).
  The benchmark reports this as an outcome mismatch; it is a real result, not a bug.
- `carousel--auto-advance` uses barrier type `unknown`, because core has no
  "auto-advancing content" type and no WCAG 2.2.2 yet.
