import { Readability } from '@mozilla/readability';
import type { Page } from '../shared/run';

// Pages longer than this are cut: the Agent reads capped text anyway.
export const MAX_PAGE_CHARS = 100_000;

// Extracts the readable text of a fetched page (ADR 0002). The HTML is parsed
// into an inert document, so scripts in it never run. Undefined when there is
// no readable text.
export function extractPage(html: string, url: string): Page | undefined {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  // Relative links and images resolve against the page's address.
  const base = doc.createElement('base');
  base.href = url;
  doc.head.prepend(base);
  const article = new Readability(doc).parse();
  const text = (article?.textContent ?? '')
    .replace(/[ \t]+/g, ' ')
    .replace(/\s*\n\s*/g, '\n')
    .trim()
    .slice(0, MAX_PAGE_CHARS);
  if (!text) return undefined;
  return { title: (article?.title ?? '').trim() || new URL(url).hostname, text };
}
