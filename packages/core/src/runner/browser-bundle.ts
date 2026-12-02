/**
 * Loads the browser build of @guidepup/virtual-screen-reader and turns it into a plain
 * script that `page.addInitScript` can run in every new document.
 *
 * The browser build is an ES module that ends with `export{A as Virtual,B as virtual}`.
 * Init scripts cannot be modules, so we wrap the code in a function (to keep its many
 * top-level names out of the page) and replace the export with an assignment to a
 * global that only Earshot uses.
 */
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';

/** The global the wrapped bundle writes to: `{ Virtual, virtual }`. */
export const VSR_GLOBAL = '__earshotVsr';

const EXPORT_RE = /export\s*\{([^}]*)\}\s*;?/g;

/**
 * Turn the ESM browser bundle source into a classic script.
 * Exported for unit tests. Throws when the bundle shape is not what we expect.
 */
export function wrapBrowserBundle(source: string): string {
  const matches = [...source.matchAll(EXPORT_RE)];
  const last = matches.at(-1);
  if (!last || last.index === undefined) {
    throw new Error('runner: virtual screen reader bundle has no export statement');
  }
  const names = new Map<string, string>();
  for (const part of (last[1] ?? '').split(',')) {
    const m = /^\s*([\w$]+)\s+as\s+([\w$]+)\s*$/.exec(part) ?? /^\s*([\w$]+)\s*$/.exec(part);
    if (!m) continue;
    const local = m[1] ?? '';
    names.set(m[2] ?? local, local);
  }
  const virtualClass = names.get('Virtual');
  const virtualInstance = names.get('virtual');
  if (!virtualClass || !virtualInstance) {
    throw new Error('runner: virtual screen reader bundle does not export Virtual and virtual');
  }
  const assign = `globalThis.${VSR_GLOBAL} = { Virtual: ${virtualClass}, virtual: ${virtualInstance} };`;
  const body = source.slice(0, last.index) + assign + source.slice(last.index + last[0].length);
  // Newline before the closing brace: the bundle ends with a `//# sourceMappingURL` comment.
  return `(function () {\nif (globalThis.${VSR_GLOBAL}) return;\n${body}\n})();`;
}

let cached: string | undefined;

/** The wrapped bundle, read once from node_modules. */
export function virtualScreenReaderScript(): string {
  if (cached !== undefined) return cached;
  const require = createRequire(import.meta.url);
  const path = require.resolve('@guidepup/virtual-screen-reader/browser.js');
  cached = wrapBrowserBundle(readFileSync(path, 'utf8'));
  return cached;
}
