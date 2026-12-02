/**
 * In-page helper script. It runs inside the browser page (as an init script, after the
 * virtual screen reader bundle) and installs `globalThis.__earshot`.
 *
 * It is a string on purpose: the core package compiles without the DOM types, and a
 * string survives bundling for the GitHub Action.
 *
 * The helper keeps an offset into the screen reader's spoken log, so each call returns
 * only the NEW lines. It returns strings and small plain objects. The session decides
 * what the agent may see (only spoken lines; see perception.ts).
 *
 * Note on wrapping: the virtual screen reader wraps around at the end of the page. A
 * real screen reader says "bottom" and stays. We detect a wrap and move back.
 */
import { VSR_GLOBAL } from './browser-bundle.ts';

/** The global the helper installs. */
export const HELPER_GLOBAL = '__earshot';

/** Result of a `nav` call. */
export interface PageNavResult {
  lines: string[];
  event?: 'no_more_items';
  cursorKey: string;
}

/** Result of `drain`: new spoken lines since the last call. */
export interface PageDrainResult {
  lines: string[];
  cursorKey: string;
}

/** Facts about the element under the virtual cursor (runner side only). */
export interface PageTargetInfo {
  found: boolean;
  focusable: boolean;
  editable: boolean;
  focused: boolean;
  disabled: boolean;
}

export const PAGE_HELPER_SCRIPT = String.raw`
(function () {
  if (globalThis.${HELPER_GLOBAL}) return;
  var LIVE = /^(polite|assertive|off): /;
  var state = { started: false, offset: 0 };

  function vsr() {
    var g = globalThis.${VSR_GLOBAL};
    if (!g) throw new Error('virtual screen reader is not loaded');
    return g;
  }
  function v() { return vsr().virtual; }
  // The virtual screen reader gives <input type=password> no role, so it would say only
  // the label. Real screen readers say "password" or "protected", so we add a role here.
  var PASSWORD_ROLE = 'password text';
  async function log() {
    var lines = (await v().spokenPhraseLog()).slice();
    var el = elementOf(v().activeNode);
    if (el && el.matches && el.matches('input[type=password]')) {
      for (var i = lines.length - 1; i >= 0; i--) {
        if (isLive(lines[i])) continue;
        if (!isEnd(lines[i]) && lines[i].indexOf(PASSWORD_ROLE) !== 0) {
          lines[i] = PASSWORD_ROLE + ', ' + lines[i];
        }
        break;
      }
    }
    return lines;
  }
  function isLive(line) { return LIVE.test(line); }
  function cursorPhrase(lines) {
    for (var i = lines.length - 1; i >= 0; i--) if (!isLive(lines[i])) return lines[i];
    return '';
  }
  function elementOf(node) {
    if (!node) return null;
    return node.nodeType === 1 ? node : node.parentElement;
  }
  function isEnd(phrase) { return phrase.indexOf('end of ') === 0; }
  function roleOf(snap) {
    if (!snap.node || snap.node.nodeType !== 1 || isEnd(snap.phrase)) return '';
    return snap.phrase.split(', ')[0];
  }
  function inForm(node) {
    var el = elementOf(node);
    return !!(el && el.closest && el.closest('form,[role="form"]'));
  }
  function matches(snap, match) {
    var role = roleOf(snap);
    if (!role) return false;
    if (match.roles.indexOf(role) >= 0) return true;
    return match.rolesInForm.indexOf(role) >= 0 && inForm(snap.node);
  }
  async function snapshot() {
    var lines = await log();
    return { node: v().activeNode, phrase: cursorPhrase(lines), len: lines.length };
  }
  function isTop(s) { return s.phrase === 'document' && s.node === document.body; }
  function isBottom(s) { return s.phrase === 'end of document' && s.node === document.body; }

  // -1: a is before b, 0: same place, 1: a is after b. "end of X" sits after X's content.
  function order(a, b) {
    if (!a.node || !b.node) return 0;
    var aEnd = isEnd(a.phrase), bEnd = isEnd(b.phrase);
    if (a.node === b.node) return aEnd === bEnd ? 0 : (aEnd ? 1 : -1);
    var pos = a.node.compareDocumentPosition(b.node);
    if (pos & 16) return aEnd ? 1 : -1; // b is inside a
    if (pos & 8) return bEnd ? -1 : 1;  // a is inside b
    if (pos & 4) return -1;             // b follows a
    return 1;
  }

  function pathOf(node) {
    var parts = [];
    while (node && node.parentNode) {
      var i = 0, s = node;
      while ((s = s.previousSibling)) i++;
      parts.push(i);
      node = node.parentNode;
    }
    return parts.reverse().join('.');
  }
  async function cursorKey() {
    var lines = await log();
    return pathOf(v().activeNode) + '|' + cursorPhrase(lines);
  }

  async function drainLines() {
    var lines = await log();
    var out = lines.slice(state.offset);
    state.offset = lines.length;
    return out;
  }
  async function result(lines, event) {
    var r = { lines: lines, cursorKey: await cursorKey() };
    if (event) r.event = event;
    return r;
  }
  function liveOnly(lines) { return lines.filter(isLive); }

  async function restart() {
    try { await v().stop(); } catch (e) { /* not started */ }
    await v().start({ container: document.body });
    state.offset = 0;
  }
  // Put the cursor back where it was, by walking from the top.
  async function restore(target, maxMoves) {
    await restart();
    for (var i = 0; i < maxMoves; i++) {
      var s = await snapshot();
      if (s.node === target.node && s.phrase === target.phrase) break;
      if (i > 0 && isBottom(s)) break;
      await v().next();
    }
    state.offset = (await log()).length;
  }

  async function step(dir) {
    var before = await snapshot();
    if (dir === 'next' && isBottom(before)) {
      return result(liveOnly(await drainLines()).concat(['end of document']), 'no_more_items');
    }
    if (dir === 'previous' && isTop(before)) {
      return result(liveOnly(await drainLines()).concat(['top of document']), 'no_more_items');
    }
    if (dir === 'next') await v().next(); else await v().previous();
    return result(await drainLines());
  }

  async function perform(plan) {
    var pending = liveOnly(await drainLines());
    var before = await snapshot();
    await v().perform(plan.command);
    var after = await snapshot();
    var fresh = (await log()).slice(before.len);
    var moved = fresh.some(function (l) { return !isLive(l); });
    if (!moved) {
      await drainLines();
      return result(pending.concat(liveOnly(fresh), [plan.notFound]), 'no_more_items');
    }
    if (!plan.jump) {
      var o = order(before, after);
      var wrapped = plan.dir === 'next' ? o >= 0 : o <= 0;
      if (wrapped) {
        await restore(before, 5000);
        return result(pending.concat(liveOnly(fresh), [plan.notFound]), 'no_more_items');
      }
    }
    return result(pending.concat(await drainLines()));
  }

  async function seek(plan) {
    var pending = liveOnly(await drainLines());
    var before = await snapshot();
    var heardLive = [];
    for (var i = 0; i < plan.maxMoves; i++) {
      var cur = await snapshot();
      if (plan.dir === 'next' && isBottom(cur)) break;
      if (plan.dir === 'previous' && isTop(cur)) break;
      if (plan.dir === 'next') await v().next(); else await v().previous();
      var s = await snapshot();
      heardLive = heardLive.concat(liveOnly((await log()).slice(cur.len)));
      if (matches(s, plan.match)) {
        await drainLines();
        return result(pending.concat(heardLive, [s.phrase]));
      }
    }
    await restore(before, 5000);
    return result(pending.concat(heardLive, [plan.notFound]), 'no_more_items');
  }

  // Like a screen reader's elements list: walk a second, private reader over the page,
  // so the user's cursor does not move.
  async function list(plan) {
    var pending = liveOnly(await drainLines());
    var walker = new (vsr().Virtual)();
    var found = [];
    try {
      await walker.start({ container: document.body });
      for (var i = 0; i < plan.maxMoves; i++) {
        await walker.next();
        var lines = await walker.spokenPhraseLog();
        var phrase = cursorPhrase(lines);
        var snap = { node: walker.activeNode, phrase: phrase };
        if (phrase === 'end of document' && snap.node === document.body) break;
        if (matches(snap, plan.match)) found.push(phrase);
      }
    } finally {
      try { await walker.stop(); } catch (e) { /* ignore */ }
    }
    var head = found.length === 0
      ? 'no ' + plan.label
      : found.length + ' ' + (found.length === 1 ? plan.label.replace(/s$/, '') : plan.label);
    return result(pending.concat([head], found));
  }

  async function nav(plan) {
    switch (plan.op) {
      case 'step': return step(plan.dir);
      case 'perform': return perform(plan);
      case 'seek': return seek(plan);
      case 'list': return list(plan);
      case 'where': {
        var pend = liveOnly(await drainLines());
        var p = cursorPhrase(await log()) || 'document';
        return result(pend.concat([p]));
      }
      case 'top': {
        var pendTop = liveOnly(await drainLines());
        await restart();
        return result(pendTop.concat(await drainLines()));
      }
    }
    throw new Error('unknown nav plan: ' + plan.op);
  }

  globalThis.${HELPER_GLOBAL} = {
    isStarted: function () { return state.started; },
    start: async function () {
      await v().start({ container: document.body });
      state.started = true;
      state.offset = (await log()).length;
      return { title: document.title };
    },
    nav: nav,
    drain: async function () { return result(await drainLines()); },
    // The reader caches its tree and only rebuilds it on DOM mutations and focus.
    // Property changes (a typed value, a checked box) do not rebuild it, so it would
    // speak stale values. A synthetic focusin on the item under the cursor makes it
    // rebuild and re-anchor there. Skipped when real focus moved somewhere else.
    refresh: async function () {
      var el = elementOf(v().activeNode);
      var active = document.activeElement;
      if (!el || !el.isConnected || el === document.body) return;
      if (active && active !== el && active !== document.body) return;
      el.dispatchEvent(new FocusEvent('focusin', { bubbles: true }));
      await new Promise(function (r) { setTimeout(r, 0); });
      await v().lastSpokenPhrase();
    },
    cursorPhrase: async function () { return cursorPhrase(await log()); },
    // The element under the virtual cursor. The session gets it as a Playwright handle,
    // so nothing in the DOM changes (changing attributes resets the reader's cursor).
    targetElement: function () {
      var el = elementOf(v().activeNode);
      return el && el !== document.body ? el : null;
    },
    targetInfo: function () {
      var el = elementOf(v().activeNode);
      var info = { found: false, focusable: false, editable: false, focused: false, disabled: false };
      if (!el || el === document.body) return info;
      info.found = true;
      info.focusable = el.tabIndex >= 0 ||
        el.matches('a[href],button,input,select,textarea,[contenteditable],[tabindex]');
      info.editable = !!el.isContentEditable ||
        el.matches('input:not([type=checkbox]):not([type=radio]):not([type=button]):not([type=submit]):not([type=reset]):not([type=image]):not([type=file]),textarea');
      info.focused = document.activeElement === el;
      info.disabled = !!el.disabled || el.getAttribute('aria-disabled') === 'true';
      return info;
    }
  };
})();
`;
