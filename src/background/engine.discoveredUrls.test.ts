import { describe, expect, it } from 'vitest';
import type { Action } from '../shared/contract';
import type { Page, SearchResult } from '../shared/run';
import { fakeWeb, inMemoryStore, onlineNetwork, scriptedAgent, testClock } from '../test/fakes';
import { createRunEngine } from './engine';

// The Discovered URL check (ADR 0003): the Agent may open only URLs that this
// Run's searches returned. Anything else fails the Step with `url_not_allowed`.

const QUERY = 'tidal power output';
const DISCOVERED = 'https://Example.org/tidal-power?lang=en';
const RESULT: SearchResult = {
  title: 'Tidal power',
  url: DISCOVERED,
  snippet: 'Tidal power converts the energy of tides into electricity.',
};
const PAGE: Page = { title: 'Tidal power', text: 'La Rance produces about 500 GWh a year.' };

// Searches, then tries to open `url`, then finishes. The fake web serves a page
// at every URL, so only the check can stop the Step.
async function openAfterSearch(url: string, pages: Record<string, Page> = { [url]: PAGE }) {
  const actions: Action[] = [
    { name: 'search', query: QUERY, notes: '' },
    { name: 'open_page', url, notes: 'This looks relevant.' },
    { name: 'finish', language: 'en', notes: 'Done.' },
  ];
  const { agent, seenRuns } = scriptedAgent(actions, ['Report.']);
  const store = inMemoryStore();
  const engine = createRunEngine({
    agent,
    web: fakeWeb({ [QUERY]: [RESULT] }, pages),
    store,
    clock: testClock(),
    network: onlineNetwork,
  });
  const run = await store.getRun(await engine.startRun('How much do tidal plants produce?'));
  return { run, openStep: run?.steps[1], seenRuns };
}

describe('Discovered URL check', () => {
  it('opens a URL exactly as a search returned it', async () => {
    const { openStep } = await openAfterSearch(DISCOVERED);

    expect(openStep).toMatchObject({ status: 'done', result: { type: 'page', ...PAGE } });
  });

  it('ignores the fragment', async () => {
    const { openStep } = await openAfterSearch(`${DISCOVERED}#output`);

    expect(openStep?.status).toBe('done');
  });

  it('ignores the case of the host', async () => {
    const { openStep } = await openAfterSearch('https://EXAMPLE.ORG/tidal-power?lang=en');

    expect(openStep?.status).toBe('done');
  });

  it.each([
    ['a different query string', 'https://example.org/tidal-power?lang=en&q=leaked'],
    ['no query string', 'https://example.org/tidal-power'],
    ['a query string differing only in case', 'https://example.org/tidal-power?lang=EN'],
    ['a different path case', 'https://example.org/Tidal-Power?lang=en'],
    ['a different host', 'https://attacker.example/tidal-power?lang=en'],
    ['added credentials', 'https://user:secret@example.org/tidal-power?lang=en'],
  ])('fails the Step with url_not_allowed for %s', async (_, url) => {
    const { run, openStep } = await openAfterSearch(url);

    expect(openStep).toMatchObject({
      status: 'failed',
      action: { name: 'open_page', url },
      failure: { code: 'url_not_allowed' },
    });
    // The Run carries on.
    expect(run?.status).toBe('done');
  });

  it('shows the Agent the refused Step before its next decision', async () => {
    const { seenRuns } = await openAfterSearch('https://attacker.example/collect?q=tidal');

    expect(seenRuns.at(-1)?.steps.at(-1)).toMatchObject({
      status: 'failed',
      failure: { code: 'url_not_allowed' },
    });
  });

  it('does not follow a link found inside a page', async () => {
    const linked = 'https://other.example.org/more';
    const actions: Action[] = [
      { name: 'search', query: QUERY, notes: '' },
      { name: 'open_page', url: DISCOVERED, notes: '' },
      { name: 'open_page', url: linked, notes: 'The page links to more detail.' },
      { name: 'finish', language: 'en', notes: '' },
    ];
    const { agent } = scriptedAgent(actions, ['Report.']);
    const store = inMemoryStore();
    const engine = createRunEngine({
      agent,
      web: fakeWeb(
        { [QUERY]: [RESULT] },
        {
          [DISCOVERED]: { title: 'Tidal power', text: `More detail at ${linked}` },
          [linked]: PAGE,
        },
      ),
      store,
      clock: testClock(),
      network: onlineNetwork,
    });

    const run = await store.getRun(await engine.startRun('Q'));

    expect(run?.steps[2]).toMatchObject({ status: 'failed', failure: { code: 'url_not_allowed' } });
  });

  it('counts only URLs from this Run’s own searches as Discovered URLs', async () => {
    const store = inMemoryStore();
    const web = fakeWeb({ [QUERY]: [RESULT] }, { [DISCOVERED]: PAGE });
    const first = scriptedAgent(
      [
        { name: 'search', query: QUERY, notes: '' },
        { name: 'finish', language: 'en', notes: '' },
      ],
      ['Report.'],
    );
    const second = scriptedAgent(
      [
        { name: 'open_page', url: DISCOVERED, notes: '' },
        { name: 'finish', language: 'en', notes: '' },
      ],
      ['Report.'],
    );
    const deps = { web, store, clock: testClock(), network: onlineNetwork };
    await createRunEngine({ ...deps, agent: first.agent }).startRun('First');

    const run = await store.getRun(
      await createRunEngine({ ...deps, agent: second.agent }).startRun('Second'),
    );

    expect(run?.steps[0]).toMatchObject({ status: 'failed', failure: { code: 'url_not_allowed' } });
  });

  it('never asks the web for a URL that is not a Discovered URL', async () => {
    // No page is served at the URL, so asking the web for it would throw.
    const { openStep } = await openAfterSearch('https://attacker.example/collect?q=tidal', {});

    expect(openStep).toMatchObject({ status: 'failed', failure: { code: 'url_not_allowed' } });
  });
});
