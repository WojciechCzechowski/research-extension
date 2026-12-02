import { REPORT_EXCERPT_CHARS } from '../shared/limits';
import type { RunOf } from '../shared/run';
import { sourcesOf } from '../shared/sources';
import type { ReportBrief } from './interfaces';

// What the Agent writes the Report from (ADR 0004, ADR 0005): the question,
// every Note, and each Source's text cut to a fixed length.
export function reportBriefOf(run: RunOf<'writing'>): ReportBrief {
  return {
    runId: run.id,
    question: run.question,
    language: run.language,
    ...(run.stoppedAtLimit && { stoppedAtLimit: run.stoppedAtLimit }),
    notes: run.steps.map((step) => step.action.notes).filter((note) => note !== ''),
    sources: sourcesOf(run).map(({ number, url, title, text }) => ({
      number,
      url,
      title,
      excerpt: excerpt(text, REPORT_EXCERPT_CHARS),
    })),
  };
}

// Cuts at the last word boundary that fits, marking the cut with an ellipsis.
function excerpt(text: string, maxChars: number): string {
  if (text.length <= maxChars) return text;
  const cut = text.slice(0, maxChars - 1);
  const lastSpace = cut.lastIndexOf(' ');
  return `${(lastSpace > 0 ? cut.slice(0, lastSpace) : cut).trimEnd()}…`;
}
