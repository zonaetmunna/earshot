/**
 * Builds `manifest.json` and `tasks/*.yaml` from the catalogue.
 *
 * Run: `pnpm --filter @earshot/fixtures generate`
 * A test fails when the files on disk do not match the catalogue.
 */
import {
  FIXTURE_BARRIER_WCAG,
  FLOWS,
  caseId,
  isCompletable,
  pagePath,
  taskFilePath,
  type BarrierKind,
  type FixtureBarrierType,
  type FixtureFlow,
  type FixtureVariant,
} from './catalogue.ts';

export const MANIFEST_SCHEMA_ID = 'earshot.bench-manifest/v1';
export const DEFAULT_MAX_STEPS = 40;
export const DEFAULT_MAX_MINUTES = 5;
export const DEFAULT_REPEATS = 3;

export interface ManifestBarrier {
  type: FixtureBarrierType;
  kind: BarrierKind;
  wcag: string[];
  where: string;
}

export interface ManifestCase {
  id: string;
  flow: string;
  variant: string;
  title: string;
  /** Page path relative to the site root, with `?variant=`. */
  page: string;
  /** Task YAML path relative to `apps/fixtures`. */
  taskFile: string;
  completable: boolean;
  expected: 'completable' | 'blocked';
  barriers: ManifestBarrier[];
  /** Barrier types we expect axe-core to flag (a hypothesis to measure). */
  axeHypothesis: FixtureBarrierType[];
  note?: string;
}

export interface Manifest {
  schema: typeof MANIFEST_SCHEMA_ID;
  description: string;
  flows: number;
  cases: ManifestCase[];
}

function toCase(flow: FixtureFlow, v: FixtureVariant): ManifestCase {
  const completable = isCompletable(v);
  const c: ManifestCase = {
    id: caseId(flow.id, v.name),
    flow: flow.id,
    variant: v.name,
    title: `${flow.title} (${v.name})`,
    page: pagePath(flow.id, v.name),
    taskFile: taskFilePath(flow.id, v.name),
    completable,
    expected: completable ? 'completable' : 'blocked',
    barriers: v.barriers.map((b) => ({
      type: b.type,
      kind: b.kind,
      wcag: [...FIXTURE_BARRIER_WCAG[b.type]],
      where: b.where,
    })),
    axeHypothesis: v.barriers.filter((b) => b.axeExpected).map((b) => b.type),
  };
  if (v.note !== undefined) c.note = v.note;
  return c;
}

export function buildManifest(flows: readonly FixtureFlow[] = FLOWS): Manifest {
  return {
    schema: MANIFEST_SCHEMA_ID,
    description:
      'Earshot benchmark cases. Each flow has a clean variant and 1 to 3 seeded-barrier ' +
      'variants. Generated from apps/fixtures/src/catalogue.ts; do not edit by hand.',
    flows: flows.length,
    cases: flows.flatMap((f) => f.variants.map((v) => toCase(f, v))),
  };
}

/** YAML single-quoted scalar. Prettier keeps this form (singleQuote: true). */
function q(value: string): string {
  return `'${value.replaceAll("'", "''")}'`;
}

/** Task YAML for one case. `${BASE_URL}` is expanded by the task loader. */
export function renderTaskYaml(flow: FixtureFlow, v: FixtureVariant): string {
  const lines: string[] = [
    '# Generated from apps/fixtures/src/catalogue.ts. Do not edit by hand.',
    `id: ${caseId(flow.id, v.name)}`,
    `goal: ${q(flow.goal)}`,
    `start_url: ${q(`\${BASE_URL}/${pagePath(flow.id, v.name)}`)}`,
  ];
  const data = Object.entries(flow.testData);
  if (data.length === 0) {
    lines.push('test_data: {}');
  } else {
    lines.push('test_data:');
    for (const [k, val] of data) lines.push(`  ${k}: ${q(val)}`);
  }
  lines.push('success:', `  text_visible: ${q(flow.successText)}`);
  lines.push(
    'budget:',
    `  max_steps: ${flow.maxSteps ?? DEFAULT_MAX_STEPS}`,
    `  max_minutes: ${DEFAULT_MAX_MINUTES}`,
  );
  lines.push('safety:', '  allowed_origins:', `    - ${q('${BASE_URL}')}`);
  const forbid = flow.forbidActivateNames ?? [];
  if (forbid.length === 0) {
    lines.push('  forbid_activate_names: []');
  } else {
    lines.push('  forbid_activate_names:');
    for (const name of forbid) lines.push(`    - ${q(name)}`);
  }
  lines.push(`repeats: ${DEFAULT_REPEATS}`);
  return lines.join('\n') + '\n';
}

/** Every task file: path (relative to `apps/fixtures`) to YAML text. */
export function buildTaskFiles(flows: readonly FixtureFlow[] = FLOWS): Map<string, string> {
  const out = new Map<string, string>();
  for (const f of flows) {
    for (const v of f.variants) out.set(taskFilePath(f.id, v.name), renderTaskYaml(f, v));
  }
  return out;
}

export function renderManifestJson(manifest: Manifest = buildManifest()): string {
  return JSON.stringify(manifest, null, 2) + '\n';
}

function escapeHtml(text: string): string {
  return text
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}

/** The site's start page: every flow with a link to each variant. */
export function renderIndexHtml(flows: readonly FixtureFlow[] = FLOWS): string {
  const items = flows.map((f) => {
    const links = f.variants
      .map((v) => {
        const blocked = isCompletable(v) ? '' : ' (blocked)';
        return `            <li><a href="${escapeHtml(pagePath(f.id, v.name))}">${escapeHtml(v.name)}</a>${blocked}</li>`;
      })
      .join('\n');
    return [
      '      <li>',
      `        <h2>${escapeHtml(f.title)}</h2>`,
      `        <p>${escapeHtml(f.goal)}</p>`,
      '        <ul>',
      links,
      '        </ul>',
      '      </li>',
    ].join('\n');
  });
  return [
    '<!doctype html>',
    '<html lang="en">',
    '  <head>',
    '    <meta charset="utf-8" />',
    '    <meta name="viewport" content="width=device-width, initial-scale=1" />',
    '    <title>Fixture Shop: all flows</title>',
    '    <link rel="stylesheet" href="assets/site.css" />',
    '  </head>',
    '  <body>',
    '    <main id="main">',
    '      <h1>Fixture Shop: all flows</h1>',
    `      <p>${flows.length} flows. Each has a clean variant and seeded-barrier variants. Generated from src/catalogue.ts.</p>`,
    '      <ul>',
    ...items,
    '      </ul>',
    '    </main>',
    '  </body>',
    '</html>',
    '',
  ].join('\n');
}
