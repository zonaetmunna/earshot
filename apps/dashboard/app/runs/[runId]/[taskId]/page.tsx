import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { AudioReplay } from '../../../../components/AudioReplay.tsx';
import { SampleNotice, VerdictBadge } from '../../../../components/Badges.tsx';
import { FindingCard } from '../../../../components/FindingCard.tsx';
import { loadReport, loadReports } from '../../../../lib/data.ts';
import { RUN_STATUS_TEXT, formatDate, totalTokens } from '../../../../lib/format.ts';
import { stuckStep, toReplayItems } from '../../../../lib/transcript.ts';
import { modelLabel } from '../../../../lib/contract.ts';

interface Params {
  runId: string;
  taskId: string;
}

// Static export: every page is built ahead of time from the files in /data.
export const dynamicParams = false;

export async function generateStaticParams(): Promise<Params[]> {
  const { reports } = await loadReports();
  return reports.flatMap((r) => r.report.journeys.map((j) => ({ runId: r.id, taskId: j.taskId })));
}

export async function generateMetadata({ params }: { params: Promise<Params> }): Promise<Metadata> {
  const { taskId } = await params;
  return { title: `Journey ${taskId}` };
}

export default async function JourneyPage({ params }: { params: Promise<Params> }) {
  const { runId, taskId } = await params;
  const loaded = await loadReport(runId);
  const journey = loaded?.report.journeys.find((j) => j.taskId === taskId);
  if (!loaded || !journey) notFound();
  const { report, sample } = loaded;

  return (
    <>
      <nav aria-label="Breadcrumb">
        <p>
          <Link href="/">All runs</Link> / <span aria-current="page">{journey.taskId}</span>
        </p>
      </nav>
      <h1>Journey: {journey.taskId}</h1>
      {sample && <SampleNotice />}
      <dl className="facts">
        <dt>Goal</dt>
        <dd>{journey.goal}</dd>
        <dt>Result</dt>
        <dd>
          <VerdictBadge journey={journey} />
        </dd>
        <dt>Runs</dt>
        <dd>
          {journey.repeats.completed} of {journey.repeats.total} completed
          {journey.repeats.stuckSamePlace > 0 &&
            `, ${journey.repeats.stuckSamePlace} stuck at the same place`}
        </dd>
        <dt>Model</dt>
        <dd>{modelLabel(report.model, report.provider)}</dd>
        <dt>Report date</dt>
        <dd>{formatDate(report.generatedAt)}</dd>
      </dl>

      <section aria-labelledby="findings">
        <h2 id="findings">Where it got stuck, and how to fix it</h2>
        {journey.findings.length === 0 ? (
          <p>No barriers found on this journey. This is not proof that the page is accessible.</p>
        ) : (
          journey.findings.map((f, i) => <FindingCard key={i} finding={f} />)
        )}
      </section>

      <section aria-labelledby="runs">
        <h2 id="runs">Runs</h2>
        {journey.runs.map((run) => {
          const items = toReplayItems(run);
          const stuck = stuckStep(run);
          const label = `Run ${run.repeatIndex + 1} of ${journey.runs.length}`;
          const domId = `run-${run.repeatIndex}`;
          return (
            <article key={run.repeatIndex} className="card" aria-labelledby={`${domId}-title`}>
              <h3 id={`${domId}-title`}>
                {label}: {RUN_STATUS_TEXT[run.status]}
              </h3>
              <p className="muted">
                {run.steps.length} steps
                {stuck !== undefined && `, stuck at step ${stuck}`} · {run.usage.requests} LLM
                requests · {totalTokens(run.usage)} tokens
                {run.modelFallback && ' · used the fallback model'}
              </p>
              {run.error && (
                <p className="notice">
                  <strong>Error:</strong> {run.error}
                </p>
              )}
              <AudioReplay id={domId} runLabel={label} items={items} />
            </article>
          );
        })}
      </section>
    </>
  );
}
