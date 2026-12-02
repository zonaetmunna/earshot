import type { Finding } from '../lib/contract.ts';
import { humanise } from '../lib/format.ts';
import { wcagLink } from '../lib/wcag.ts';

/** One likely barrier: what happened, the WCAG criteria and how to fix it. */
export function FindingCard({
  finding,
  headingLevel = 3,
}: {
  finding: Finding;
  headingLevel?: 3 | 4;
}) {
  const Heading = headingLevel === 3 ? 'h3' : 'h4';
  const axe = finding.evidence.diagnoser?.axe ?? [];
  const domNote = finding.evidence.diagnoser?.domNote;
  return (
    <article className="card">
      <Heading>
        Likely barrier: {humanise(finding.barrierType)} (step {finding.step})
      </Heading>
      <dl className="facts">
        <dt>What the agent noticed</dt>
        <dd>{humanise(finding.symptom)}</dd>
        <dt>Confidence</dt>
        <dd>{humanise(finding.confidence)}</dd>
        <dt>Likely cause</dt>
        <dd>{finding.cause}</dd>
        <dt>How to fix</dt>
        <dd>{finding.fixHint}</dd>
        <dt>WCAG 2.2</dt>
        <dd>
          {finding.wcag.length === 0 ? (
            'No criterion mapped (unknown barrier type).'
          ) : (
            <ul>
              {finding.wcag.map((id) => {
                const link = wcagLink(id);
                return (
                  <li key={id}>
                    <a href={link.href}>{link.label}</a>
                  </li>
                );
              })}
            </ul>
          )}
        </dd>
      </dl>
      {finding.evidence.transcript.length > 0 && (
        <>
          <p>
            <strong>Evidence from the transcript:</strong>
          </p>
          <ul>
            {finding.evidence.transcript.map((line, i) => (
              <li key={i} className="mono">
                {line}
              </li>
            ))}
          </ul>
        </>
      )}
      {(domNote || axe.length > 0) && (
        <>
          <p>
            <strong>Diagnoser (reads the page after the run):</strong>
          </p>
          <ul>
            {domNote && <li>{domNote}</li>}
            {axe.map((v) => (
              <li key={v.id}>
                axe-core <code>{v.id}</code>
                {v.impact ? ` (${v.impact})` : ''}: {v.help}
              </li>
            ))}
          </ul>
        </>
      )}
      {finding.links.length > 0 && (
        <>
          <p>
            <strong>Read more:</strong>
          </p>
          <ul>
            {finding.links.map((href) => (
              <li key={href}>
                <a href={href}>{href}</a>
              </li>
            ))}
          </ul>
        </>
      )}
    </article>
  );
}
