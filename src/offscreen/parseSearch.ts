import type { SearchResult } from '../shared/run';

// DuckDuckGo's HTML results link through a redirect (`/l/?uddg=<url>`); the
// real address is in `uddg`. Other links are used as they are.
function resolveLink(href: string): string | undefined {
  let url: URL;
  try {
    url = new URL(href, 'https://duckduckgo.com');
  } catch {
    return undefined;
  }
  if (url.hostname.endsWith('duckduckgo.com') && url.pathname === '/l/') {
    const target = url.searchParams.get('uddg');
    if (!target) return undefined;
    try {
      url = new URL(target);
    } catch {
      return undefined;
    }
  }
  return url.protocol === 'http:' || url.protocol === 'https:' ? url.href : undefined;
}

const clean = (text: string | null | undefined) => (text ?? '').replace(/\s+/g, ' ').trim();

export type ParsedSearch = { results: SearchResult[]; challenged: boolean };

// Reads the ranked results (in page order) from a DuckDuckGo HTML results
// page. Ads and entries without a usable web address are skipped. A page that
// is DuckDuckGo's bot check, not a results page, is reported as `challenged`.
export function parseSearchResults(html: string): ParsedSearch {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  const results: SearchResult[] = [];
  for (const item of doc.querySelectorAll('.result')) {
    if (item.classList.contains('result--ad')) continue;
    const link = item.querySelector<HTMLAnchorElement>('a.result__a');
    const url = resolveLink(link?.getAttribute('href') ?? '');
    const title = clean(link?.textContent);
    if (!url || !title) continue;
    results.push({ title, url, snippet: clean(item.querySelector('.result__snippet')?.textContent) });
  }
  const challenged = results.length === 0 && doc.querySelector('.anomaly-modal__modal, [class*="anomaly-modal"]') !== null;
  return { results, challenged };
}
