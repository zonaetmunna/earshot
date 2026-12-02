/* global window, document */
/**
 * Fixture helper, loaded by every flow page before the page script.
 *
 * - Reads `?variant=` from the URL. Allowed names are in `<body data-variants="...">`.
 * - Removes markup for other variants: `data-only="a b"` keeps an element only in those
 *   variants, `data-not="a b"` removes it in those variants.
 * - Gives page scripts small helpers as `window.Fixture`. The helpers that BREAK things
 *   (toDiv, iconOnly, unlabel, flattenHeadings) are how seeded barriers are made.
 */
(() => {
  'use strict';

  const body = document.body;
  const main = document.getElementById('main');
  const allowed = (body.dataset.variants || 'clean').split(/\s+/).filter(Boolean);
  const requested = new URLSearchParams(window.location.search).get('variant') || 'clean';
  const known = allowed.includes(requested);
  const variant = known ? requested : 'clean';
  document.documentElement.dataset.variant = variant;

  const words = (value) => (value || '').split(/\s+/).filter(Boolean);
  for (const el of [...document.querySelectorAll('[data-only]')]) {
    if (!words(el.dataset.only).includes(variant)) el.remove();
  }
  for (const el of [...document.querySelectorAll('[data-not]')]) {
    if (words(el.dataset.not).includes(variant)) el.remove();
  }

  // Two shared live regions. They exist before any message, so screen readers notice changes.
  const makeRegion = (id, politeness) => {
    const el = document.createElement('div');
    el.id = id;
    el.className = 'visually-hidden';
    el.setAttribute('aria-live', politeness);
    el.setAttribute('aria-atomic', 'true');
    body.append(el);
    return el;
  };
  const politeRegion = makeRegion('fixture-status', 'polite');
  const assertiveRegion = makeRegion('fixture-alert', 'assertive');

  /** Speak a message through a live region (clear first, so a repeat is spoken again). */
  function announce(text, { assertive = false } = {}) {
    const region = assertive ? assertiveRegion : politeRegion;
    region.textContent = '';
    setTimeout(() => {
      region.textContent = text;
    }, 30);
  }

  const ICONS = {
    'arrow-right': '<path d="M5 12h12M13 6l6 6-6 6" />',
    'arrow-left': '<path d="M19 12H7M11 6l-6 6 6 6" />',
    search: '<circle cx="10" cy="10" r="6" /><path d="M15 15l6 6" />',
    trash: '<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13" />',
    cloud: '<path d="M7 18h10a4 4 0 0 0 0-8 6 6 0 0 0-11 2 3 3 0 0 0 1 6z" />',
  };

  /** An SVG icon that screen readers ignore. */
  function icon(name) {
    const span = document.createElement('span');
    span.className = 'icon';
    span.innerHTML =
      '<svg aria-hidden="true" focusable="false" viewBox="0 0 24 24" width="20" height="20" ' +
      'fill="none" stroke="currentColor" stroke-width="2">' +
      (ICONS[name] || '') +
      '</svg>';
    return span;
  }

  /** BARRIER: replace a button with a div that keeps its look and click handler only. */
  function toDiv(button) {
    const div = document.createElement('div');
    for (const attr of button.attributes) {
      if (['type', 'role', 'aria-pressed', 'aria-expanded', 'aria-checked'].includes(attr.name)) {
        continue;
      }
      div.setAttribute(attr.name, attr.value);
    }
    div.classList.add('btn-look');
    div.removeAttribute('tabindex');
    div.append(...button.childNodes);
    button.replaceWith(div);
    return div;
  }

  /** BARRIER: a button that shows only an icon and has no accessible name. */
  function iconOnly(button, iconName) {
    button.replaceChildren(icon(iconName));
    button.removeAttribute('aria-label');
    button.removeAttribute('title');
    button.classList.add('icon-btn');
    return button;
  }

  /** BARRIER: labels become visible text that screen readers do not get. */
  function unlabel(root = main) {
    for (const label of [...root.querySelectorAll('label[for]')]) {
      const span = document.createElement('span');
      span.className = 'label-look';
      span.setAttribute('aria-hidden', 'true');
      span.append(...label.childNodes);
      label.replaceWith(span);
    }
  }

  /** BARRIER: headings become styled divs. */
  function flattenHeadings(root = main) {
    for (const h of [...root.querySelectorAll('h1, h2, h3, h4, h5, h6')]) {
      const div = document.createElement('div');
      div.className = `heading-look ${h.tagName.toLowerCase()}-look`;
      if (h.id) div.id = h.id;
      if (h.hasAttribute('tabindex')) div.setAttribute('tabindex', h.getAttribute('tabindex'));
      div.append(...h.childNodes);
      h.replaceWith(div);
    }
  }

  /** Remove old field errors inside `root`. */
  function clearErrors(root) {
    for (const el of [...root.querySelectorAll('[data-error-for]')]) el.remove();
    for (const input of [...root.querySelectorAll('[aria-invalid]')]) {
      input.removeAttribute('aria-invalid');
      const before = input.dataset.describedbyBefore;
      if (before) input.setAttribute('aria-describedby', before);
      else input.removeAttribute('aria-describedby');
      delete input.dataset.describedbyBefore;
    }
  }

  /**
   * Show an error for a field.
   * announce=true (clean): text next to the field, aria-invalid, aria-describedby, focus, alert.
   * announce=false (barrier): plain text in `silentHost`; nothing is spoken; focus stays.
   */
  function fieldError(input, text, { announce: speak = true, silentHost } = {}) {
    const msg = document.createElement('p');
    msg.className = 'error';
    msg.dataset.errorFor = input.id;
    msg.textContent = text;
    if (!speak) {
      (silentHost || input.form || main).append(msg);
      return;
    }
    msg.id = `${input.id}-error`;
    input.insertAdjacentElement('afterend', msg);
    const before = input.getAttribute('aria-describedby') || '';
    input.dataset.describedbyBefore = before;
    input.setAttribute('aria-invalid', 'true');
    input.setAttribute('aria-describedby', `${before} ${msg.id}`.trim());
    input.focus();
    announce(text, { assertive: true });
  }

  /** Replace the page content with a focused heading: the task is done. */
  function succeed(text, detail) {
    main.replaceChildren();
    const h1 = document.createElement('h1');
    h1.tabIndex = -1;
    h1.className = 'success';
    h1.textContent = text;
    main.append(h1);
    if (detail) {
      const p = document.createElement('p');
      p.textContent = detail;
      main.append(p);
    }
    const p = document.createElement('p');
    const back = document.createElement('a');
    back.href = '../index.html';
    back.textContent = 'Back to all flows';
    p.append(back);
    main.append(p);
    document.title = `${text} - Fixture Shop`;
    h1.focus();
  }

  /**
   * Show a visible status message in `host`.
   * announce=true: also speak it. announce=false: silent (the unannounced_status barrier).
   */
  function status(host, text, { announce: speak = true } = {}) {
    host.textContent = text;
    host.hidden = false;
    if (speak) announce(text);
  }

  if (!known) {
    const warn = document.createElement('p');
    warn.className = 'error';
    warn.setAttribute('role', 'alert');
    warn.textContent = `Unknown variant "${requested}". Showing the clean variant.`;
    main.prepend(warn);
  }

  window.Fixture = {
    variant,
    is: (...names) => names.includes(variant),
    $: (selector) => document.querySelector(selector),
    $$: (selector) => [...document.querySelectorAll(selector)],
    announce,
    icon,
    toDiv,
    iconOnly,
    unlabel,
    flattenHeadings,
    clearErrors,
    fieldError,
    succeed,
    status,
  };
})();
