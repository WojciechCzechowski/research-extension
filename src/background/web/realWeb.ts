import { MIN_PAGE_CHARS, TIMEOUTS } from '../../shared/limits';
import type { Page, SearchResult } from '../../shared/run';
import { WebFailure, type Web } from '../interfaces';

// Turns HTML into data. Needs a DOM, so it runs in the offscreen document
// (ADR 0002); the service worker only fetches.
export interface HtmlParser {
  parseSearch(html: string): Promise<{ results: SearchResult[]; challenged: boolean }>;
  // Undefined when the page has no readable text.
  extractPage(html: string, url: string): Promise<Page | undefined>;
}

// Renders a page in a real tab and reads its live DOM (ticket 16). Rejects with
// a `WebFailure`; undefined when the rendered page has no text either. It
// refuses Excluded domains itself.
export interface TabRenderer {
  render(url: string): Promise<Page | undefined>;
}

export const SEARCH_URL = 'https://html.duckduckgo.com/html/';
const MAX_RESULTS = 10;

const isAbort = (error: unknown) =>
  error instanceof DOMException && (error.name === 'AbortError' || error.name === 'TimeoutError');

// The timeouts here only cancel the request: the engine owns the Step's
// timeout and its failure (ADR 0012).
// The real Web: DuckDuckGo's HTML results and fetched pages. Neither request
// carries the user's cookies (ADR 0003). There is no fallback search provider.
export function createRealWeb(
  parser: HtmlParser,
  fetchImpl: typeof fetch = (input, init) => fetch(input, init),
  tabs?: TabRenderer,
): Web {
  return {
    async search(query) {
      try {
        const response = await fetchImpl(`${SEARCH_URL}?${new URLSearchParams({ q: query })}`, {
          credentials: 'omit',
          signal: AbortSignal.timeout(TIMEOUTS.searchMs),
        });
        // DuckDuckGo answers a bot check with 202 and a page without results.
        if (response.status !== 200) throw new Error(`Search answered ${response.status}`);
        const { results, challenged } = await parser.parseSearch(await response.text());
        if (challenged) throw new Error('Search answered with a bot check');
        return results.slice(0, MAX_RESULTS);
      } catch {
        // Whatever went wrong, the search could not be used.
        throw new WebFailure('search_unavailable');
      }
    },

    async readPage(url) {
      let html: string;
      // Where the fetch ended up after redirects; a tab opens there, not at a link that may bounce.
      let finalUrl = url;
      try {
        const response = await fetchImpl(url, {
          credentials: 'omit',
          signal: AbortSignal.timeout(TIMEOUTS.pageMs),
        });
        if (!response.ok) throw new WebFailure('page_blocked');
        const type = response.headers.get('content-type') ?? '';
        if (!/\b(text\/html|application\/xhtml\+xml)\b/i.test(type))
          throw new WebFailure('extraction_empty');
        html = await response.text();
        if (response.url) finalUrl = response.url;
      } catch (error) {
        if (error instanceof WebFailure) throw error;
        // A refused connection, a CORS or TLS error: the site did not let us in.
        throw new WebFailure(isAbort(error) ? 'page_timeout' : 'page_blocked');
      }
      // A parser that fails (no offscreen document, a page Readability chokes on)
      // fails this Step only, never the Run.
      const page = await parser.extractPage(html, url).catch(() => undefined);
      if (page && page.text.length >= MIN_PAGE_CHARS) return page;
      // Too little text: probably a client-rendered shell, so try a real tab (ADR 0002).
      // The short page is still the best answer if the tab does no better.
      let rendered: Page | undefined;
      let tabFailure: unknown;
      if (tabs) {
        try {
          rendered = await tabs.render(finalUrl);
        } catch (error) {
          tabFailure = error;
        }
      }
      const best = rendered && rendered.text.length > (page?.text.length ?? 0) ? rendered : page;
      if (best) return best;
      if (tabFailure instanceof WebFailure && tabFailure.code === 'page_timeout') throw tabFailure;
      throw new WebFailure('extraction_empty');
    },
  };
}
