import Link from 'next/link';
import { SampleBadge } from '../components/Badges.tsx';
import { VerdictBadge } from '../components/Badges.tsx';
import { loadReports } from '../lib/data.ts';
import { formatDate, humanise, totalTokens } from '../lib/format.ts';
import { modelLabel } from '../lib/contract.ts';

/** Home: every report in /data, newest first, with one row per journey. */
export default async function HomePage() {
  const { reports, problems } = await loadReports();
  return (
    <>
      <h1>Journey runs</h1>
      <p>
        Each run is one call of <code>earshot run</code>. An AI agent tried to finish each journey
        using only a virtual screen reader. Open a journey to see the step-by-step transcript, where
        it got stuck, the WCAG criteria and how to fix the problem.
      </p>
      {reports.length === 0 && (
        <p className="notice">
          No reports yet. Copy a <code>run.json</code> file into <code>apps/dashboard/data/</code>{' '}
          and build again.
        </p>
      )}
      {problems.length > 0 && (
        <div className="notice" role="note">
          <p>Some files in the data folder were skipped because they are not valid reports:</p>
          <ul>
            {problems.map((p) => (
              <li key={p.file}>
                <code>{p.file}</code>: {p.message}
              </li>
            ))}
          </ul>
        </div>
      )}
      {reports.map(({ id, sample, report }) => (
        <section key={id} aria-labelledby={`run-${id}`} className="card">
          <h2 id={`run-${id}`}>
            Run of {formatDate(report.generatedAt)} {sample && <SampleBadge />}
          </h2>
          <p className="muted">
            Model {modelLabel(report.model, report.provider)} · {report.usage.requests} LLM requests
            ({report.usage.cachedRequests} from cache) · {totalTokens(report.usage)} tokens · file{' '}
            <code>{id}.json</code>
          </p>
          <div className="table-wrap">
            <table>
              <caption className="visually-hidden">Journeys in this run</caption>
              <thead>
                <tr>
                  <th scope="col">Journey</th>
                  <th scope="col">Result</th>
                  <th scope="col">Stuck at</th>
                  <th scope="col">Likely barrier</th>
                  <th scope="col" className="num">
                    Completed runs
                  </th>
                </tr>
              </thead>
              <tbody>
                {report.journeys.map((j) => {
                  const f = j.findings[0];
                  return (
                    <tr key={j.taskId}>
                      <th scope="row">
                        <Link href={`/runs/${id}/${j.taskId}/`}>{j.taskId}</Link>
                        <br />
                        <span className="muted">{j.goal}</span>
                      </th>
                      <td>
                        <VerdictBadge journey={j} />
                      </td>
                      <td>{f ? `Step ${f.step}` : 'Not stuck'}</td>
                      <td>{f ? humanise(f.barrierType) : 'None found'}</td>
                      <td className="num">
                        {j.repeats.completed} of {j.repeats.total}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      ))}
    </>
  );
}
