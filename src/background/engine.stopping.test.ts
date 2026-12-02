import { describe, expect, it } from 'vitest';
import type { Action } from '../shared/contract';
import { DEFAULT_LIMITS, FALLBACK_REPORT_LANGUAGE, type Limits } from '../shared/limits';
import type { Run } from '../shared/run';
import {
  fakeWeb,
  inMemoryStore,
  onlineNetwork,
  recordingStore,
  reportsSavedBeforeDone,
  scriptedAgent,
  testClock,
} from '../test/fakes';
import { createRunEngine } from './engine';
import type { Agent, Clock, ReportBrief, Store } from './interfaces';

const QUESTION = 'How much energy do tidal power plants produce?';
const RESULT = {
  title: 'Tidal power',
  url: 'https://example.org/tidal',
  snippet: 's',
};
const PAGE = {
  title: 'Tidal power',
  text: 'La Rance produces about 500 GWh a year.',
};
const search = (notes = ''): Action => ({
  name: 'search',
  query: 'tidal',
  notes,
});
const open = (notes = ''): Action => ({
  name: 'open_page',
  url: RESULT.url,
  notes,
});
const finish: Action = { name: 'finish', language: 'de', notes: '' };

// An Agent that plays back Actions, but hangs on the decision (or, with
// `hangAfterChunks`, in the Report stream) the test wants to interrupt.
function hangingAgent(options: {
  actions: Action[];
  hangAtDecision?: number;
  hangAfterChunks?: number;
  clock?: Clock;
  decisionMs?: number;
}) {
  const { agent: scripted, seenBriefs } = scriptedAgent(options.actions, ['One ', 'two ', 'three']);
  let decisions = 0;
  let chunksSent = 0;
  const agent: Agent = {
    async decide(run) {
      decisions += 1;
      if (decisions === options.hangAtDecision) await new Promise<never>(() => {});
      await options.clock?.sleep(options.decisionMs ?? 0);
      return scripted.decide(run);
    },
    async *writeReport(brief: ReportBrief) {
      for await (const chunk of scripted.writeReport(brief)) {
        if (chunksSent === options.hangAfterChunks) await new Promise<never>(() => {});
        chunksSent += 1;
        yield chunk;
      }
    },
  };
  return {
    agent,
    seenBriefs,
    decisions: () => decisions,
    chunks: () => chunksSent,
  };
}

function setup(agent: Agent, options: { limits?: Partial<Limits>; clock?: Clock } = {}) {
  const { store, saved } = recordingStore();
  const engine = createRunEngine({
    agent,
    web: fakeWeb({ tidal: [RESULT] }, { [RESULT.url]: PAGE }),
    store,
    clock: options.clock ?? testClock(),
    network: onlineNetwork,
    limits: { ...DEFAULT_LIMITS, ...options.limits },
  });
  const latest = async (): Promise<Run | undefined> => store.getActiveRun();
  return { engine, store, saved, latest };
}

const until = (condition: () => boolean) =>
  new Promise<void>((resolve) => {
    const check = () => (condition() ? resolve() : setTimeout(check, 0));
    check();
  });

describe('Write report now', () => {
  it('moves a running Run to writing and writes the Report from what was gathered', async () => {
    const hanging = hangingAgent({
      actions: [search('Search note'), open()],
      hangAtDecision: 3,
    });
    const { engine, store } = setup(hanging.agent);

    const finished = engine.startRun(QUESTION);
    await until(() => hanging.decisions() === 3);
    await engine.writeNow();
    const run = await store.getRun(await finished);

    expect(run).toMatchObject({
      status: 'done',
      language: FALLBACK_REPORT_LANGUAGE,
      report: 'One two three',
    });
    expect(run?.steps.map((step) => step.action.name)).toEqual(['search', 'open_page']);
    expect(hanging.seenBriefs[0]?.stoppedAtLimit).toBeUndefined();
  });

  it('does nothing while the Report is already being written', async () => {
    const hanging = hangingAgent({ actions: [finish], hangAfterChunks: 1 });
    const { engine, store } = setup(hanging.agent);

    const finished = engine.startRun(QUESTION);
    await until(() => hanging.chunks() === 1);
    await engine.writeNow();
    await engine.cancel();

    expect((await store.getRun(await finished))?.status).toBe('cancelled');
  });
});

describe('Cancel', () => {
  it('moves a running Run to cancelled without a Report', async () => {
    const hanging = hangingAgent({ actions: [search()], hangAtDecision: 2 });
    const { engine, store } = setup(hanging.agent);

    const finished = engine.startRun(QUESTION);
    await until(() => hanging.decisions() === 2);
    await engine.cancel();
    const run = await store.getRun(await finished);

    expect(run?.status).toBe('cancelled');
    expect(run?.steps).toHaveLength(1);
    expect(hanging.seenBriefs).toHaveLength(0);
    expect(await store.getActiveRun()).toBeUndefined();
  });

  it('stops a Report that is being written and discards it: no part of it is ever saved', async () => {
    const hanging = hangingAgent({ actions: [finish], hangAfterChunks: 2 });
    const { engine, store, saved } = setup(hanging.agent);

    const finished = engine.startRun(QUESTION);
    await until(() => hanging.chunks() === 2);
    await engine.cancel();
    const run = await store.getRun(await finished);

    expect(run?.status).toBe('cancelled');
    expect(run).not.toHaveProperty('report');
    expect(reportsSavedBeforeDone(saved)).toEqual([]);
  });

  it('lets a new Run start afterwards', async () => {
    const hanging = hangingAgent({
      actions: [search(), finish],
      hangAtDecision: 1,
    });
    const { engine } = setup(hanging.agent);

    const first = engine.startRun(QUESTION);
    await until(() => hanging.decisions() === 1);
    await engine.cancel();
    await first;

    await expect(engine.startRun('Another question')).resolves.toEqual(expect.any(String));
  });

  it('cancels a Run that is cancelled while it is still being saved', async () => {
    const hanging = hangingAgent({ actions: [search()] });
    const inner = inMemoryStore();
    let adding = false;
    let release!: () => void;
    const gate = new Promise<void>((resolve) => (release = resolve));
    const store: Store = {
      ...inner,
      async addRun(run) {
        adding = true;
        await gate;
        return inner.addRun(run);
      },
    };
    const engine = createRunEngine({
      agent: hanging.agent,
      web: fakeWeb({}, {}),
      store,
      clock: testClock(),
      network: onlineNetwork,
    });

    const finished = engine.startRun(QUESTION);
    await until(() => adding);
    await engine.cancel();
    release();

    expect((await inner.getRun(await finished))?.status).toBe('cancelled');
  });

  it('does nothing when no Run is active', async () => {
    const { engine } = setup(scriptedAgent([], []).agent);
    await expect(engine.cancel()).resolves.toBeUndefined();
    await expect(engine.writeNow()).resolves.toBeUndefined();
  });
});

describe('Limits', () => {
  it('moves to writing at the step limit and says so in the Report brief', async () => {
    const { agent, seenBriefs } = scriptedAgent([search(), search(), search()], ['Report']);
    const { engine, store } = setup(agent, { limits: { maxSteps: 2 } });

    const run = await store.getRun(await engine.startRun(QUESTION));

    expect(run?.steps).toHaveLength(2);
    expect(run).toMatchObject({ status: 'done', stoppedAtLimit: 'steps' });
    expect(seenBriefs[0]).toMatchObject({ stoppedAtLimit: 'steps' });
  });

  it('reads the limits the user has set when research begins', async () => {
    const { agent } = scriptedAgent([search(), search(), search()], ['Report']);
    const store = inMemoryStore();
    const engine = createRunEngine({
      agent,
      web: fakeWeb({ tidal: [RESULT] }, { [RESULT.url]: PAGE }),
      store,
      clock: testClock(),
      network: onlineNetwork,
      limits: async () => ({ ...DEFAULT_LIMITS, maxSteps: 1 }),
    });

    const run = await store.getRun(await engine.startRun(QUESTION));

    expect(run).toMatchObject({ status: 'done', stoppedAtLimit: 'steps' });
    expect(run?.steps).toHaveLength(1);
  });

  it('moves to writing at the page limit', async () => {
    const { agent, seenBriefs } = scriptedAgent([search(), open(), open(), search()], ['Report']);
    const { engine, store } = setup(agent, { limits: { maxPages: 2 } });

    const run = await store.getRun(await engine.startRun(QUESTION));

    expect(run?.steps.map((step) => step.action.name)).toEqual([
      'search',
      'open_page',
      'open_page',
    ]);
    expect(run).toMatchObject({ status: 'done', stoppedAtLimit: 'pages' });
    expect(seenBriefs[0]).toMatchObject({ stoppedAtLimit: 'pages' });
  });

  it('moves to writing at the whole-Run time limit', async () => {
    const clock = testClock(0);
    const { agent } = hangingAgent({
      actions: [search(), search(), search()],
      clock,
      decisionMs: 400,
    });
    const { engine, store } = setup(agent, {
      clock,
      limits: { maxRunMs: 1_000 },
    });

    const run = await store.getRun(await engine.startRun(QUESTION));

    expect(run?.steps).toHaveLength(3);
    expect(run).toMatchObject({ status: 'done', stoppedAtLimit: 'time' });
  });

  it('does not mark a Run that finished by itself', async () => {
    const { agent } = scriptedAgent([search(), finish], ['Report']);
    const { engine, store } = setup(agent, { limits: { maxSteps: 2 } });

    const run = await store.getRun(await engine.startRun(QUESTION));

    expect(run).toMatchObject({ status: 'done', language: 'de' });
    expect(run).not.toHaveProperty('stoppedAtLimit');
  });
});
