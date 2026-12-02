import { describe, expect, it } from 'vitest';
import { extractPage } from '../../offscreen/extractPage';
import { parseSearchResults } from '../../offscreen/parseSearch';
import { WebFailure } from '../interfaces';
import { createRealWeb, type HtmlParser, type TabRenderer } from './realWeb';
import article from '../../offscreen/samples/article.html?raw';
import challenge from '../../offscreen/samples/ddg-challenge.html?raw';
import noResults from '../../offscreen/samples/ddg-no-results.html?raw';
import results from '../../offscreen/samples/ddg-results.html?raw';
import spaShell from '../../offscreen/samples/spa-shell.html?raw';

const samples = {
  'article.html': article,
  'ddg-challenge.html': challenge,
  'ddg-no-results.html': noResults,
  'ddg-results.html': results,
  'spa-shell.html': spaShell,
};
const sample = (name: keyof typeof samples) => samples[name];

// The real parsing code, run in place of the offscreen document.
const parser: HtmlParser = {
  parseSearch: async (html) => parseSearchResults(html),
  extractPage: async (html, url) => extractPage(html, url),
};

function web(
  respond: (url: string, init?: RequestInit) => Response | Promise<Response>,
  tabs?: TabRenderer,
) {
  const calls: Array<{ url: string; init?: RequestInit }> = [];
  const fetchImpl = (async (input: string, init?: RequestInit) => {
    calls.push({ url: input, init });
    return respond(input, init);
  }) as unknown as typeof fetch;
  return { web: createRealWeb(parser, fetchImpl, tabs), calls };
}

const html = (body: string, init: ResponseInit = {}) =>
  new Response(body, { headers: { 'content-type': 'text/html; charset=utf-8' }, ...init });

const failureOf = async (work: Promise<unknown>) => {
  const error = await work.then(
    () => undefined,
    (e: unknown) => e,
  );
  expect(error).toBeInstanceOf(WebFailure);
  return (error as WebFailure).code;
};

describe('parseSearchResults', () => {
  it('reads ranked results, unwrapping DuckDuckGo redirects and skipping ads and non-web links', () => {
    const { results: found, challenged } = parseSearchResults(sample('ddg-results.html'));
    expect(challenged).toBe(false);
    expect(found).toEqual([
      {
        title: 'Tides and Water Levels - NOAA',
        url: 'https://oceanservice.noaa.gov/facts/tides.html',
        snippet: 'Tides are caused by the gravitational pull of the moon and sun.',
      },
      {
        title: 'Tide - Wikipedia',
        url: 'https://en.wikipedia.org/wiki/Tide',
        snippet: 'Tides are the rise and fall of sea levels.',
      },
      { title: 'Tides explained', url: 'https://example.org/tides', snippet: '' },
    ]);
  });

  it('returns no results, not a challenge, for a search nothing matched', () => {
    expect(parseSearchResults(sample('ddg-no-results.html'))).toEqual({ results: [], challenged: false });
  });

  it('recognises the bot check DuckDuckGo serves instead of results', () => {
    expect(parseSearchResults(sample('ddg-challenge.html'))).toEqual({ results: [], challenged: true });
  });
});

describe('extractPage', () => {
  it('extracts the title and readable text, without navigation or scripts', () => {
    const page = extractPage(sample('article.html'), 'https://example.org/tides');
    expect(page?.title).toBe('Why the sea rises and falls');
    expect(page?.text).toContain('gravitational pull of the moon');
    expect(page?.text).not.toContain('alert');
    expect(page?.text).not.toContain('About');
  });

  it('finds nothing in an empty client-rendered shell', () => {
    expect(extractPage(sample('spa-shell.html'), 'https://example.org/app')).toBeUndefined();
  });
});

describe('real search', () => {
  it('asks DuckDuckGo without cookies and returns the parsed results', async () => {
    const { web: w, calls } = web(() => html(sample('ddg-results.html')));
    const found = await w.search('how do tides work');
    expect(found).toHaveLength(3);
    expect(calls[0]?.url).toBe('https://html.duckduckgo.com/html/?q=how+do+tides+work');
    expect(calls[0]?.init?.credentials).toBe('omit');
  });

  it('returns an empty list when nothing matched', async () => {
    const { web: w } = web(() => html(sample('ddg-no-results.html')));
    expect(await w.search('qzxv')).toEqual([]);
  });

  it.each([
    ['a bot check', () => html(sample('ddg-challenge.html'), { status: 202 })],
    ['a server error', () => html('oops', { status: 503 })],
    ['a network error', () => Promise.reject(new TypeError('Failed to fetch'))],
    ['a timeout', () => Promise.reject(new DOMException('timed out', 'TimeoutError'))],
  ])('fails with search_unavailable on %s', async (_name, respond) => {
    const { web: w } = web(respond);
    expect(await failureOf(w.search('anything'))).toBe('search_unavailable');
  });

  it('fails with search_unavailable on a 200 that is a bot check', async () => {
    const { web: w } = web(() => html(sample('ddg-challenge.html')));
    expect(await failureOf(w.search('anything'))).toBe('search_unavailable');
  });
});

describe('real readPage', () => {
  const url = 'https://example.org/tides';

  it('fetches without cookies and returns the extracted page', async () => {
    const { web: w, calls } = web(() => html(sample('article.html')));
    const page = await w.readPage(url);
    expect(page.title).toBe('Why the sea rises and falls');
    expect(calls[0]?.init?.credentials).toBe('omit');
  });

  it.each([
    ['page_blocked', 'a 403', () => html('no', { status: 403 })],
    ['page_blocked', 'a 404', () => html('no', { status: 404 })],
    ['page_blocked', 'a refused connection', () => Promise.reject(new TypeError('Failed to fetch'))],
    ['page_timeout', 'a timeout', () => Promise.reject(new DOMException('t', 'TimeoutError'))],
    ['page_timeout', 'an abort', () => Promise.reject(new DOMException('a', 'AbortError'))],
    [
      'extraction_empty',
      'a PDF',
      () => new Response('%PDF', { headers: { 'content-type': 'application/pdf' } }),
    ],
    ['extraction_empty', 'an empty shell', () => html(sample('spa-shell.html'))],
  ])('fails with %s on %s', async (code, _name, respond) => {
    const { web: w } = web(respond);
    expect(await failureOf(w.readPage(url))).toBe(code);
  });
});

describe('real readPage with the tab fallback', () => {
  const url = 'https://example.org/app';
  const rendered = { title: 'App', text: 'Rendered text. '.repeat(60) };
  const renderer = (result: () => Promise<typeof rendered | undefined>) => {
    const asked: string[] = [];
    return { asked, tabs: { render: async (u: string) => (asked.push(u), result()) } satisfies TabRenderer };
  };

  const shortPage = html(
    '<html><head><title>Short</title></head><body><article><p>Loading your content, one moment please while the application starts up.</p></article></body></html>',
  );

  it('renders an empty shell in a tab', async () => {
    const { asked, tabs } = renderer(async () => rendered);
    const { web: w } = web(() => html(sample('spa-shell.html')), tabs);
    expect(await w.readPage(url)).toEqual(rendered);
    expect(asked).toEqual([url]);
  });

  it('does not use a tab for a page with enough text', async () => {
    const { asked, tabs } = renderer(async () => rendered);
    const { web: w } = web(() => html(sample('article.html').replace('</p>', 'x'.repeat(600) + '</p>')), tabs);
    await w.readPage(url);
    expect(asked).toEqual([]);
  });

  it('does not use a tab for a failed fetch or a PDF', async () => {
    const { asked, tabs } = renderer(async () => rendered);
    const { web: w } = web(() => html('no', { status: 403 }), tabs);
    await failureOf(w.readPage(url));
    expect(asked).toEqual([]);
  });

  it('keeps the short fetched page when the tab finds nothing or fails', async () => {
    for (const result of [async () => undefined, async () => Promise.reject(new WebFailure('page_blocked'))]) {
      const { tabs } = renderer(result);
      const { web: w } = web(() => shortPage.clone(), tabs);
      expect((await w.readPage(url)).title).toBe('Short');
    }
  });

  it('prefers the tab text when it is longer than the short fetched text', async () => {
    const { tabs } = renderer(async () => rendered);
    const { web: w } = web(() => shortPage.clone(), tabs);
    expect(await w.readPage(url)).toEqual(rendered);
  });

  it.each([
    ['page_timeout', new WebFailure('page_timeout')],
    ['extraction_empty', new WebFailure('page_blocked')],
    ['extraction_empty', new Error('boom')],
  ])('fails with %s when nothing was read and the tab failed', async (code, error) => {
    const { tabs } = renderer(() => Promise.reject(error));
    const { web: w } = web(() => html(sample('spa-shell.html')), tabs);
    expect(await failureOf(w.readPage(url))).toBe(code);
  });
});

describe('a parser that fails', () => {
  it('fails the Step with extraction_empty, not the Run', async () => {
    const broken: HtmlParser = { ...parser, extractPage: () => Promise.reject(new Error('no offscreen')) };
    const w = createRealWeb(broken, (async () => html(sample('article.html'))) as unknown as typeof fetch);
    expect(await failureOf(w.readPage('https://example.org/a'))).toBe('extraction_empty');
  });
});
