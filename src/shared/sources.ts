import { pageOf, type Run } from './run';

// A Source is a page the Run read. Sources are numbered in the order they were
// first read, and a Citation `[n]` in the Report points to Source n. The
// numbering is derived from the Run alone, so the Agent writing the Report and
// the UI rendering it always agree on it.
export type Source = {
  number: number;
  url: string;
  title: string;
  text: string;
};

export function sourcesOf(run: Run): Source[] {
  const sources: Source[] = [];
  const seen = new Set<string>();
  for (const step of run.steps) {
    const page = pageOf(step);
    if (!page || step.action.name !== 'open_page' || seen.has(step.action.url)) continue;
    seen.add(step.action.url);
    sources.push({ number: sources.length + 1, url: step.action.url, ...page });
  }
  return sources;
}

// The site a Source is on, for showing next to its title.
export function domainOf(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return url;
  }
}
