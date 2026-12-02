import { modelLabel, type Finding, type JourneyReport, type Report } from '../types.ts';
import { BARRIER_INFO, SYMPTOM_LABEL } from './barriers.ts';
import { WCAG_INFO } from './wcag.ts';

/** Make text safe for one Markdown table cell. */
export function cell(text: string): string {
  return text.replace(/\r?\n/g, ' ').replace(/\|/g, '\\|').trim() || '-';
}

function verdictText(j: JourneyReport): string {
  const { total, completed } = j.repeats;
  switch (j.verdict) {
    case 'completed':
      return 'Completed';
    case 'stuck':
      return 'Stuck';
    case 'flaky':
      return `Flaky (${total - completed}/${total} stuck)`;
    case 'error':
      return 'Error';
    case 'not_testable':
      return 'Not testable';
  }
}

function runsText(j: JourneyReport): string {
  const { total, completed, stuckSamePlace } = j.repeats;
  if (j.verdict === 'completed') return `${completed}/${total}`;
  if (j.verdict === 'stuck') return `${stuckSamePlace}/${total}`;
  return `${total - completed}/${total}`;
}

function mainFinding(j: JourneyReport): Finding | undefined {
  return j.verdict === 'completed' ? undefined : j.findings[0];
}

function barrierTitle(f: Finding): string {
  const title = BARRIER_INFO[f.barrierType].title;
  return f.confidence === 'low' ? `${title}?` : title;
}

function fence(lines: readonly string[]): string {
  const body = lines.join('\n').replace(/````/g, "'''");
  return `\`\`\`\`text\n${body}\n\`\`\`\``;
}

function findingDetails(f: Finding): string {
  const wcag = f.wcag.map((c) => `[${c} ${WCAG_INFO[c].name}](${WCAG_INFO[c].url})`).join(', ');
  const lines = [
    `- **${BARRIER_INFO[f.barrierType].title}** at step ${f.step} (confidence: ${f.confidence})`,
    `  - What happened: ${SYMPTOM_LABEL[f.symptom]}.`,
    `  - Likely cause: ${f.cause}`,
    `  - How to fix: ${f.fixHint}`,
    `  - WCAG: ${wcag || 'none mapped'}`,
  ];
  if (f.evidence.diagnoser?.domNote) lines.push(`  - Page check: ${f.evidence.diagnoser.domNote}`);
  const out = lines.join('\n');
  if (f.evidence.transcript.length === 0) return out;
  const transcript = fence(f.evidence.transcript)
    .split('\n')
    .map((l) => `  ${l}`)
    .join('\n');
  return `${out}\n\n  What the screen reader said:\n\n${transcript}`;
}

/** Render `report.md` (the PR comment shape from DESIGN.md 5.3). */
export function renderMarkdown(report: Report, opts: { detailsUrl?: string } = {}): string {
  const out: string[] = [];
  out.push('### Earshot journey check (triage, not certification)', '');
  out.push('| Journey | Result | Stuck at | Likely barrier | WCAG | Runs |');
  out.push('|---|---|---|---|---|---|');
  for (const j of report.journeys) {
    const f = mainFinding(j);
    out.push(
      `| ${cell(j.taskId)} | ${verdictText(j)} | ${f ? `step ${f.step}` : '-'} | ${
        f ? cell(barrierTitle(f)) : '-'
      } | ${f ? f.wcag.join(' ') || '-' : '-'} | ${runsText(j)} |`,
    );
  }
  out.push('');
  const u = report.usage;
  const usageText =
    `Requests: ${u.requests} (+${u.cachedRequests} from cache) · ` +
    `Tokens: ${u.inputTokens} in / ${u.outputTokens} out · ` +
    `Model: ${modelLabel(report.model, report.provider)}`;
  out.push(
    opts.detailsUrl ? `${usageText} · Details and audio replay: ${opts.detailsUrl}` : usageText,
  );

  const withFindings = report.journeys.filter((j) => j.findings.length > 0);
  if (withFindings.length > 0) {
    out.push('', '<details><summary>Findings</summary>', '');
    for (const j of withFindings) {
      out.push(`#### ${cell(j.taskId)}`, '', `Goal: ${j.goal}`, '');
      for (const f of j.findings) out.push(findingDetails(f), '');
    }
    out.push('</details>');
  }
  out.push('', `> ${report.disclaimer}`, '');
  return out.join('\n');
}
