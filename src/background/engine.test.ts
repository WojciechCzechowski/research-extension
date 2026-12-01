import { describe, expect, it, vi } from 'vitest';
import type { Agent, Store } from './interfaces';
import { REPORT_EXCERPT_CHARS } from '../shared/limits';
import { RUN_INDEX_KEY, type Run } from '../shared/run';
import { createMemoryStorageArea } from '../test/memoryStorageArea';
import { fakeWeb, inMemoryStore, manualClock, onlineNetwork, scriptedAgent, testClock } from '../test/fakes';
import { createRunEngine } from './engine';

const QUESTION = 'How much energy do tidal power plants produce?';
const RESULT = {
  title: 'Tidal power - Encyclopedia',
  url: 'https://example.org/tidal-power',
  snippet: 'Tidal power converts the energy of tides into electricity.',
};
const PAGE = {
  title: 'Tidal power',
  text: 'La Rance produces about 500 GWh a year.',
};

function setup() {
  const { agent, seenRuns } = scriptedAgent(
    [
      { name: 'search', query: 'tidal power output', notes: '' },
      {
        name: 'open_page',
        url: RESULT.url,
        notes: 'The encyclopedia entry looks most relevant.',
      },
      {
        name: 'finish',
        language: 'en',
        notes: 'La Rance produces about 500 GWh a year.',
      },
    ],
    ['Tidal plants produce ', 'modest amounts of energy.'],
  );
  const web = fakeWeb({ 'tidal power output': [RESULT] }, { [RESULT.url]: PAGE });
  const area = createMemoryStorageArea();
  const store = inMemoryStore(area);
  const clock = testClock(1_000);
  const engine = createRunEngine({
    agent,
    web,
    store,
    clock,
    network: onlineNetwork,
  });
  return { engine, store, area, seenRuns };
}

describe('Run engine', () => {
  it('runs a question to a saved Report, recording each Step with its Action and Note', async () => {
    const { engine, store } = setup();

    const runId = await engine.startRun(QUESTION);

    const run = await store.getRun(runId);
    expect(run).toMatchObject({
      question: QUESTION,
      status: 'done',
      language: 'en',
      report: 'Tidal plants produce modest amounts of energy.',
    });
    expect(run?.steps).toMatchObject([
      {
        status: 'done',
        action: { name: 'search', query: 'tidal power output', notes: '' },
        result: { type: 'search', results: [RESULT] },
      },
      {
        status: 'done',
        action: {
          name: 'open_page',
          url: RESULT.url,
          notes: 'The encyclopedia entry looks most relevant.',
        },
        result: { type: 'page', ...PAGE },
      },
      {
        status: 'done',
        action: {
          name: 'finish',
          notes: 'La Rance produces about 500 GWh a year.',
        },
        result: { type: 'finish' },
      },
    ]);
  });

  it('lists the Run in the index', async () => {
    const { engine, area } = setup();

    const runId = await engine.startRun(QUESTION);

    expect(await area.get(RUN_INDEX_KEY)).toEqual({ [RUN_INDEX_KEY]: [runId] });
  });

  it('shows the Agent every earlier Step before each decision', async () => {
    const { engine, seenRuns } = setup();

    await engine.startRun(QUESTION);

    expect(seenRuns.map((run) => run.steps.map((step) => step.action.name))).toEqual([
      [],
      ['search'],
      ['search', 'open_page'],
    ]);
  });

  it('rejects a second Run while one is active, and accepts one once it is done', async () => {
    const { agent: scripted } = scriptedAgent(
      [{ name: 'finish', language: 'en', notes: '' }],
      ['Report'],
    );
    let release!: () => void;
    const held = new Promise<void>((resolve) => (release = resolve));
    let entered!: () => void;
    const decisionStarted = new Promise<void>((resolve) => (entered = resolve));
    const agent: Agent = {
      async decide(run) {
        entered();
        await held;
        return scripted.decide(run);
      },
      writeReport: (run) => scripted.writeReport(run),
    };
    const store = inMemoryStore();
    const engine = createRunEngine({
      agent,
      web: fakeWeb({}, {}),
      store,
      clock: testClock(),
      network: onlineNetwork,
    });

    const first = engine.startRun(QUESTION);
    await decisionStarted;

    await expect(engine.startRun('Another question')).rejects.toThrow(/already active/);
    release();
    const firstId = await first;

    expect((await store.getRun(firstId))?.status).toBe('done');
    await expect(engine.startRun('Another question')).rejects.toThrow('no Actions left');
  });

  it('rejects two Runs started at the same moment', async () => {
    const { engine } = setup();

    const results = await Promise.allSettled([
      engine.startRun(QUESTION),
      engine.startRun(QUESTION),
    ]);

    expect(results[0]?.status).toBe('fulfilled');
    expect(results[1]).toMatchObject({
      status: 'rejected',
      reason: { message: expect.stringMatching(/already active/) },
    });
  });

  it('records a failed page on its Step, shows it to the Agent, and carries on', async () => {
    const blocked = 'https://example.org/blocked';
    const { agent, seenRuns } = scriptedAgent(
      [
        { name: 'search', query: 'tidal power output', notes: '' },
        { name: 'open_page', url: blocked, notes: 'Found a promising page.' },
        { name: 'open_page', url: RESULT.url, notes: 'That page refused access.' },
        { name: 'finish', language: 'en', notes: 'Enough.' },
      ],
      ['Report'],
    );
    const store = inMemoryStore();
    const engine = createRunEngine({
      agent,
      web: fakeWeb(
        { 'tidal power output': [RESULT, { ...RESULT, url: blocked }] },
        { [blocked]: { failure: 'page_blocked' }, [RESULT.url]: PAGE },
      ),
      store,
      clock: testClock(),
      network: onlineNetwork,
    });

    const run = await store.getRun(await engine.startRun(QUESTION));

    expect(run?.status).toBe('done');
    expect(run?.steps.map((step) => step.status)).toEqual(['done', 'failed', 'done', 'done']);
    expect(run?.steps[1]).toMatchObject({
      status: 'failed',
      action: { name: 'open_page', url: blocked },
      failure: { code: 'page_blocked' },
    });
    expect(seenRuns[2]?.steps[1]).toMatchObject({ status: 'failed', failure: { code: 'page_blocked' } });
  });

  it('does not treat an error that is not a Step failure as one', async () => {
    const { agent } = scriptedAgent(
      [
        { name: 'search', query: 'tidal power output', notes: '' },
        { name: 'open_page', url: RESULT.url, notes: '' },
      ],
      [],
    );
    const engine = createRunEngine({
      agent,
      web: fakeWeb({ 'tidal power output': [RESULT] }, {}),
      store: inMemoryStore(),
      clock: testClock(),
      network: onlineNetwork,
    });

    await expect(engine.startRun(QUESTION)).rejects.toThrow('No fake page');
  });

  it('writes the Report from all Notes and the numbered Sources, with capped excerpts', async () => {
    const second = { title: 'Long page', url: 'https://example.org/long' };
    const longText = 'word '.repeat(REPORT_EXCERPT_CHARS);
    const { agent, seenBriefs } = scriptedAgent(
      [
        { name: 'search', query: 'tidal power output', notes: '' },
        { name: 'open_page', url: RESULT.url, notes: 'Two results.' },
        { name: 'open_page', url: second.url, notes: 'La Rance makes 500 GWh.' },
        // Reading a page twice does not make it a second Source.
        { name: 'open_page', url: RESULT.url, notes: 'The long page is long.' },
        { name: 'finish', language: 'pl', notes: 'Enough.' },
      ],
      ['Raport'],
    );
    const engine = createRunEngine({
      agent,
      web: fakeWeb(
        { 'tidal power output': [RESULT, { ...second, snippet: '' }] },
        { [RESULT.url]: PAGE, [second.url]: { title: second.title, text: longText } },
      ),
      store: inMemoryStore(),
      clock: testClock(),
      network: onlineNetwork,
    });

    await engine.startRun(QUESTION);

    expect(seenBriefs).toHaveLength(1);
    const brief = seenBriefs[0];
    expect(brief).toMatchObject({
      question: QUESTION,
      language: 'pl',
      notes: ['Two results.', 'La Rance makes 500 GWh.', 'The long page is long.', 'Enough.'],
    });
    expect(brief?.sources).toMatchObject([
      { number: 1, url: RESULT.url, title: PAGE.title, excerpt: PAGE.text },
      { number: 2, url: second.url, title: second.title },
    ]);
    expect(brief?.sources[1]?.excerpt.length).toBeLessThanOrEqual(REPORT_EXCERPT_CHARS);
  });

  it('saves the Report while it streams, about every 150 ms, and the whole Report at the end', async () => {
    const { clock, advance } = manualClock();
    const chunks = Array.from({ length: 10 }, (_, i) => `part ${i}. `);
    const { agent: scripted } = scriptedAgent([{ name: 'finish', language: 'en', notes: '' }], []);
    const agent: Agent = {
      decide: (run) => scripted.decide(run),
      async *writeReport() {
        for (const chunk of chunks) {
          advance(50);
          yield chunk;
        }
      },
    };
    const saved: Array<{ at: number; run: Run }> = [];
    const inner = inMemoryStore();
    const store: Store = {
      ...inner,
      async saveRun(run) {
        saved.push({ at: clock.now(), run: structuredClone(run) });
        await inner.saveRun(run);
      },
    };
    const engine = createRunEngine({ agent, web: fakeWeb({}, {}), store, clock, network: onlineNetwork });

    const run = await store.getRun(await engine.startRun(QUESTION));

    const drafts = saved.filter(({ run }) => run.status === 'writing' && run.report !== '');
    expect(drafts.length).toBeGreaterThan(1);
    expect(drafts.length).toBeLessThan(chunks.length);
    for (const [i, draft] of drafts.entries()) {
      const previous = drafts[i - 1];
      if (previous) expect(draft.at - previous.at).toBeGreaterThanOrEqual(150);
      expect(chunks.join('').startsWith(draft.run.status === 'writing' ? draft.run.report : '')).toBe(true);
    }
    expect(run).toMatchObject({ status: 'done', report: chunks.join('') });
  });

  it('saves text that arrives just after a save even if the stream then stalls', async () => {
    const { clock, advance } = manualClock();
    let stalled!: () => void;
    const stall = new Promise<void>((resolve) => (stalled = resolve));
    const { agent: scripted } = scriptedAgent([{ name: 'finish', language: 'en', notes: '' }], []);
    const agent: Agent = {
      decide: (run) => scripted.decide(run),
      async *writeReport() {
        yield 'First. ';
        advance(10);
        yield 'Second. ';
        // The stream stalls here until the test has looked at what was saved.
        await stall;
        yield 'Third.';
      },
    };
    const store = inMemoryStore();
    const engine = createRunEngine({ agent, web: fakeWeb({}, {}), store, clock, network: onlineNetwork });

    const finished = engine.startRun(QUESTION);
    await vi.waitFor(async () => {
      expect(await store.getActiveRun()).toMatchObject({ status: 'writing', report: 'First. ' });
    });
    advance(150);
    await vi.waitFor(async () => {
      expect(await store.getActiveRun()).toMatchObject({ status: 'writing', report: 'First. Second. ' });
    });
    stalled();

    expect(await store.getRun(await finished)).toMatchObject({ status: 'done', report: 'First. Second. Third.' });
  });
});
