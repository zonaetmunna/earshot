/**
 * The benchmark manifest (`apps/fixtures/manifest.json`): which cases exist, what the
 * expected outcome is, and which barriers are seeded (ground truth).
 */
import { readFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';
import { BARRIER_WCAG, BarrierSchema, BarrierTypeSchema, type BenchmarkCase } from '@earshot/core';

export const MANIFEST_SCHEMA_ID = 'earshot.bench-manifest/v1';

/** Default manifest: the fixture site in this repo. */
export const DEFAULT_MANIFEST_PATH = fileURLToPath(
  new URL('../../../apps/fixtures/manifest.json', import.meta.url),
);

/** One case in the manifest: a `BenchmarkCase` plus human and page details. */
export const ManifestCaseSchema = z
  .object({
    id: z.string().min(1),
    flow: z.string().min(1),
    variant: z.string().min(1),
    title: z.string(),
    /** Page path relative to the site root, with `?variant=`. */
    page: z.string().min(1),
    /** Task YAML path relative to the manifest folder. */
    taskFile: z.string().min(1),
    completable: z.boolean(),
    expected: z.enum(['completable', 'blocked']),
    barriers: z.array(BarrierSchema),
    /** Barrier types we expect axe-core to flag. A hypothesis, not a claim. */
    axeHypothesis: z.array(BarrierTypeSchema),
    note: z.string().optional(),
  })
  .strict();
export type ManifestCase = z.infer<typeof ManifestCaseSchema>;

export const ManifestSchema = z
  .object({
    schema: z.literal(MANIFEST_SCHEMA_ID),
    description: z.string(),
    flows: z.number().int().positive(),
    cases: z.array(ManifestCaseSchema).min(1),
  })
  .strict()
  .superRefine((m, ctx) => {
    const seen = new Set<string>();
    for (const [i, c] of m.cases.entries()) {
      const at = (msg: string) =>
        ctx.addIssue({ code: 'custom', path: ['cases', i], message: msg });
      if (seen.has(c.id)) at(`duplicate case id "${c.id}"`);
      seen.add(c.id);
      const blocking = c.barriers.some((b) => b.kind === 'blocking');
      if (c.completable === blocking)
        at(`${c.id}: "completable" must be false only with a blocking barrier`);
      if ((c.expected === 'completable') !== c.completable)
        at(`${c.id}: "expected" does not match "completable"`);
      if (c.variant === 'clean' && c.barriers.length > 0)
        at(`${c.id}: a clean case has no barriers`);
      if (c.variant !== 'clean' && c.barriers.length === 0)
        at(`${c.id}: a barrier case needs barriers`);
      for (const b of c.barriers) {
        const want = BARRIER_WCAG[b.type].join(',');
        if (b.wcag.join(',') !== want) at(`${c.id}: WCAG for ${b.type} must be [${want}]`);
      }
    }
  });
export type Manifest = z.infer<typeof ManifestSchema>;

export interface LoadedManifest {
  manifest: Manifest;
  /** Folder that `taskFile` paths are relative to. */
  root: string;
}

export function parseManifest(json: unknown): Manifest {
  const parsed = ManifestSchema.safeParse(json);
  if (!parsed.success) {
    throw new Error(`bench: invalid manifest: ${z.prettifyError(parsed.error)}`);
  }
  return parsed.data;
}

export async function loadManifest(path: string = DEFAULT_MANIFEST_PATH): Promise<LoadedManifest> {
  let text: string;
  try {
    text = await readFile(path, 'utf8');
  } catch (err) {
    throw new Error(`bench: cannot read manifest ${path}: ${(err as Error).message}`, {
      cause: err,
    });
  }
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch (err) {
    throw new Error(`bench: manifest ${path} is not JSON: ${(err as Error).message}`, {
      cause: err,
    });
  }
  return { manifest: parseManifest(json), root: dirname(resolve(path)) };
}

/** The contract type (`BenchmarkCase`) for one manifest case. */
export function toBenchmarkCase(c: ManifestCase): BenchmarkCase {
  return {
    id: c.id,
    flow: c.flow,
    variant: c.variant,
    taskFile: c.taskFile,
    completable: c.completable,
    barriers: c.barriers,
  };
}

/** Keep cases whose id contains one of the filter words (empty filter keeps all). */
export function filterCases<T extends { id: string }>(
  cases: readonly T[],
  filter: readonly string[],
): T[] {
  if (filter.length === 0) return [...cases];
  return cases.filter((c) => filter.some((f) => c.id.includes(f)));
}
