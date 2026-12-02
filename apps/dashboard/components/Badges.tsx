import type { JourneyReport } from '../lib/contract.ts';
import { verdictText } from '../lib/format.ts';

/** Verdict as text plus colour (never colour alone). */
export function VerdictBadge({ journey }: { journey: Pick<JourneyReport, 'verdict' | 'repeats'> }) {
  return <span className={`badge ${journey.verdict}`}>{verdictText(journey)}</span>;
}

export function SampleBadge() {
  return <span className="badge sample">Sample data</span>;
}

export function SampleNotice() {
  return (
    <p className="notice sample" role="note">
      <strong>Sample data.</strong> This report is made up to show how the dashboard works. It is
      not a real run of Earshot on a real website.
    </p>
  );
}
