import type { Metadata } from 'next';
import { SampleBadge } from '../../components/Badges.tsx';
import { sortLeaderboard, toolName } from '../../lib/bench.ts';
import { loadLeaderboards } from '../../lib/data.ts';
import { formatDate, percent } from '../../lib/format.ts';

export const metadata: Metadata = { title: 'Benchmark leaderboard' };

const steps = (mean: number | null, p90: number | null): string =>
  mean === null || p90 === null ? 'not measured' : `${Math.round(mean * 10) / 10} / ${p90}`;

export default async function LeaderboardPage() {
  const boards = await loadLeaderboards();
  return (
    <>
      <h1>Benchmark leaderboard</h1>
      <p>
        The benchmark runs each tool on test pages with known, seeded barriers. It counts how many
        barriers each tool finds (recall), how many of its reports are right (precision), and how
        often it reports a barrier on a clean page (false positive rate).
      </p>
      <dl className="facts">
        <dt>Clean done</dt>
        <dd>Share of clean pages where the agent finished the journey.</dd>
        <dt>Recall</dt>
        <dd>Share of seeded barriers the tool found. Higher is better.</dd>
        <dt>Precision</dt>
        <dd>Share of reported barriers that were real. Higher is better.</dd>
        <dt>False positive rate</dt>
        <dd>Share of clean pages with a wrong report. Lower is better.</dd>
        <dt>Requests</dt>
        <dd>
          LLM requests used. All models are free (local or free tier), so we count requests, not
          money.
        </dd>
      </dl>
      {boards.length === 0 && (
        <p className="notice">
          No benchmark results yet. Run <code>earshot bench --agent baseline --axe</code> and copy
          its <code>leaderboard.json</code> into <code>data/bench/</code>.
        </p>
      )}
      {boards.map(({ id, sample, data }) => (
        <section key={id} aria-labelledby={`lb-${id}`} className="card">
          <h2 id={`lb-${id}`}>
            Results of {formatDate(data.generatedAt)} {sample && <SampleBadge />}
          </h2>
          {sample && (
            <p className="notice sample" role="note">
              <strong>Sample data.</strong> These numbers are made up to show the table layout. They
              are not real benchmark results.
            </p>
          )}
          {data.note && <p className="notice">{data.note}</p>}
          <div className="table-wrap">
            <table>
              <caption>Tools ranked by recall, then precision</caption>
              <thead>
                <tr>
                  <th scope="col" className="num">
                    Rank
                  </th>
                  <th scope="col">Tool or model</th>
                  <th scope="col" className="num">
                    Cases
                  </th>
                  <th scope="col" className="num">
                    Clean done
                  </th>
                  <th scope="col" className="num">
                    Recall
                  </th>
                  <th scope="col" className="num">
                    Precision
                  </th>
                  <th scope="col" className="num">
                    False positive rate
                  </th>
                  <th scope="col" className="num">
                    Steps (mean / p90)
                  </th>
                  <th scope="col" className="num">
                    Requests
                  </th>
                </tr>
              </thead>
              <tbody>
                {sortLeaderboard(data.rows).map((row, i) => (
                  <tr key={`${row.tool}-${row.model ?? ''}`}>
                    <td className="num">{i + 1}</td>
                    <th scope="row">{toolName(row)}</th>
                    <td className="num">{row.cases}</td>
                    <td className="num">{percent(row.cleanCompletion)}</td>
                    <td className="num">{percent(row.recall)}</td>
                    <td className="num">{percent(row.precision)}</td>
                    <td className="num">{percent(row.falsePositiveRate)}</td>
                    <td className="num">{steps(row.stepsMean, row.stepsP90)}</td>
                    <td className="num">{row.usage.requests}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      ))}
    </>
  );
}
