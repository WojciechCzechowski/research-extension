import { describe, expect, it } from 'vitest';
import type { Action } from '../shared/contract';
import { PAGE_STEP_MS, TIMEOUTS } from '../shared/limits';
import { RUN_SCHEMA_VERSION, type Run, type SearchResult } from '../shared/run';
import {
  fakeWeb,
  inMemoryStore,
  manualClock,
  onlineNetwork,
  recordingStore,
  reportsSavedBeforeDone,
  scriptedAgent,
  testClock,
} from '../test/fakes';
import { createRunEngine } from './engine';
import { AgentFailure, type Agent, type Clock, type Store, type Web } from './interfaces';
import { TEST_AGENT } from '../test/testAgent';

// Timeouts, retries and the circuit breaker (ADR 0012).

const QUESTION = 'How much energy do tidal power plants produce?';
const RESULT = { title: 'Tidal power', url: 'https://example.org/tidal', snippet: 's' };
const OTHER = { title: 'Barrages', url: 'https://example.org/barrage', snippet: 's' };
const THIRD = { title: 'Lagoons', url: 'https://example.org/lagoon', snippet: 's' };
const PAGE = { title: 'Tidal power', text: 'La Rance produces about 500 GWh a year.' };
const search: Action = { name: 'search', query: 'tidal', notes: '' };
const openPage = (url: string): Action => ({ name: 'open_page', url, notes: '' });
const finish: Action = { name: 'finish', language: 'en', notes: '' };
const REPORT = ['Tidal plants ', 'produce modest amounts.'];

const never = () => new Promise<never>(() => {});
const web = fakeWeb(
  { tidal: [RESULT, OTHER, THIRD] },
  {
    [RESULT.url]: PAGE,
    [OTHER.url]: { failure: 'page_blocked' },
    [THIRD.url]: { failure: 'extraction_empty' },
  },
);

function engineWith(agent: Agent, options: { clock?: Clock; web?: Web; store?: Store } = {}) {
  const store = options.store ?? inMemoryStore();
  const engine = createRunEngine({
    agent,
    web: options.web ?? web,
    store,
    clock: options.clock ?? testClock(),
    network: onlineNetwork,
  });
  return { engine, store };
}

// An Agent whose decisions fail with the given errors first, in order, and
// then play the script.
function agentFailingFirst(failures: Error[], actions: Action[], report = REPORT): Agent {
  const { agent } = scriptedAgent(actions, report);
  const remaining = [...failures];
  return {
    async decide(run) {
      const failure = remaining.shift();
      if (failure) throw failure;
      return agent.decide(run);
    },
    writeReport: (brief) => agent.writeReport(brief),
  };
}

const rateLimited = (retryAfterMs?: number) => new AgentFailure('rate_limited', retryAfterMs);

// Lets the engine's pending work run, so it is waiting on the Clock.
async function settle() {
  for (let i = 0; i < 20; i++) await Promise.resolve();
  await new Promise((resolve) => setTimeout(resolve, 0));
}

const retriesShown = (saved: Run[]) =>
  saved.flatMap((run) => ('retry' in run && run.retry ? [run.retry] : []));

describe('Run engine: rate limits', () => {
  it('retries a rate limit, showing each wait, and the Run carries on', async () => {
    const { store, saved } = recordingStore();
    const agent = agentFailingFirst([rateLimited(), rateLimited()], [search, finish]);
    const { engine } = engineWith(agent, { store });

    const run = await store.getRun(await engine.startRun(QUESTION));

    expect(run?.status).toBe('done');
    expect(retriesShown(saved).map(({ attempt, delayMs }) => ({ attempt, delayMs }))).toEqual([
      { attempt: 1, delayMs: 2_000 },
      { attempt: 2, delayMs: 4_000 },
    ]);
    // Once the Agent answers, the wait is no longer shown.
    expect(run && 'retry' in run && run.retry).toBeFalsy();
  });

  it('waits at least as long as the service asked for', async () => {
    const { store, saved } = recordingStore();
    const agent = agentFailingFirst([rateLimited(30_000)], [search, finish]);
    const { engine } = engineWith(agent, { store, clock: testClock(0) });

    const run = await store.getRun(await engine.startRun(QUESTION));

    expect(retriesShown(saved)[0]?.delayMs).toBe(30_000);
    expect(run?.steps[0]?.startedAt).toBeGreaterThanOrEqual(30_000);
  });

  it('fails the Run as rate_limited, retryable, after 3 retries', async () => {
    const { store, saved } = recordingStore();
    const agent = agentFailingFirst(
      [rateLimited(), rateLimited(), rateLimited(), rateLimited()],
      [search, finish],
    );
    const { engine } = engineWith(agent, { store });

    const run = await store.getRun(await engine.startRun(QUESTION));

    expect(run).toMatchObject({
      status: 'failed',
      stoppedIn: { phase: 'running' },
      error: { code: 'rate_limited', retryable: true },
    });
    expect(retriesShown(saved).map((retry) => retry.attempt)).toEqual([1, 2, 3]);
  });

  it('retries a rate limit on the Report, writing it again from the start', async () => {
    const { agent: scripted } = scriptedAgent([finish], REPORT);
    let refused = false;
    const agent: Agent = {
      decide: scripted.decide,
      async *writeReport(brief) {
        if (!refused) {
          refused = true;
          throw rateLimited();
        }
        yield* scripted.writeReport(brief);
      },
    };
    const { store, saved } = recordingStore();
    const { engine } = engineWith(agent, { store, clock: testClock(0) });

    const run = await store.getRun(await engine.startRun(QUESTION));

    expect(run).toMatchObject({ status: 'done', report: REPORT.join('') });
    // Writing starts again after the 2s wait, and once text arrives the wait
    // is over, and the panel is told so.
    const writing = saved.filter((run) => run.status === 'writing');
    expect(
      writing.map((run) => ({ retry: 'retry' in run && run.retry !== undefined, startedAt: run.writingStartedAt })),
    ).toEqual([
      { retry: false, startedAt: 0 },
      { retry: true, startedAt: 0 },
      { retry: true, startedAt: 2_000 },
      { retry: false, startedAt: 2_000 },
    ]);
    expect(reportsSavedBeforeDone(saved)).toEqual([]);
  });

  it('leaves a Run the user cancelled while it waited to retry cancelled', async () => {
    const { clock } = manualClock();
    const agent = agentFailingFirst([rateLimited()], [search, finish]);
    const { engine, store } = engineWith(agent, { clock });

    const finished = engine.startRun(QUESTION);
    await settle();
    expect(await store.getActiveRun()).toMatchObject({ retry: { attempt: 1 } });
    await engine.cancel();

    expect(await store.getRun(await finished)).toMatchObject({ status: 'cancelled' });
  });

  it('keeps counting retries after the service worker restarts', async () => {
    const store = inMemoryStore();
    const waiting: Run = {
      schemaVersion: RUN_SCHEMA_VERSION,
      agent: TEST_AGENT,
      id: 'r1',
      question: QUESTION,
      createdAt: 0,
      status: 'running',
      steps: [],
      retry: { code: 'rate_limited', attempt: 3, delayMs: 8_000, retryAt: 8_000 },
    };
    await store.addRun(waiting);
    const { engine } = engineWith(agentFailingFirst([rateLimited()], [search, finish]), {
      store,
      clock: testClock(0),
    });

    await engine.continueActiveRun();

    // The last retry was refused too, so there are none left.
    expect(await store.getRun('r1')).toMatchObject({
      status: 'failed',
      error: { code: 'rate_limited', retryable: true },
    });
  });
});

describe('Run engine: other Agent failures', () => {
  it('fails the Run as connection_error, retryable, without retrying', async () => {
    const agent = agentFailingFirst([new AgentFailure('connection_error')], [search, finish]);
    const { engine, store } = engineWith(agent);

    const run = await store.getRun(await engine.startRun(QUESTION));

    expect(run).toMatchObject({
      status: 'failed',
      error: { code: 'connection_error', retryable: true },
    });
  });

  it('fails the Run as auth_failed, not retryable, and Resume is refused', async () => {
    const agent = agentFailingFirst([new AgentFailure('auth_failed')], [search, finish]);
    const { engine, store } = engineWith(agent);

    const id = await engine.startRun(QUESTION);

    expect(await store.getRun(id)).toMatchObject({
      status: 'failed',
      error: { code: 'auth_failed', retryable: false },
    });
    await expect(engine.resume(id)).rejects.toThrow();
  });
});

describe('Run engine: timeouts', () => {
  it('fails the Run as agent_timeout, retryable, when a decision takes about 60s', async () => {
    const { clock, advance } = manualClock();
    const { engine, store } = engineWith({ decide: never, writeReport: async function* () {} }, { clock });

    const finished = engine.startRun(QUESTION);
    await settle();
    advance(TIMEOUTS.decisionMs - 1);
    await settle();
    expect((await store.getActiveRun())?.status).toBe('running');

    advance(1);
    expect(await store.getRun(await finished)).toMatchObject({
      status: 'failed',
      stoppedIn: { phase: 'running' },
      error: { code: 'agent_timeout', retryable: true },
    });
  });

  it('fails a stalled Report stream after about 30s with no text, and Resume writes it again', async () => {
    const { clock, advance } = manualClock();
    const { agent: scripted } = scriptedAgent([finish], REPORT);
    let stalled = false;
    const agent: Agent = {
      decide: scripted.decide,
      async *writeReport(brief) {
        if (!stalled) {
          stalled = true;
          yield 'The first words';
          await never();
        }
        yield* scripted.writeReport(brief);
      },
    };
    const { store, saved } = recordingStore();
    const { engine } = engineWith(agent, { clock, store });

    const finished = engine.startRun(QUESTION);
    await settle();
    advance(TIMEOUTS.reportSilenceMs - 1);
    await settle();
    expect((await store.getActiveRun())?.status).toBe('writing');

    advance(1);
    const id = await finished;
    expect(await store.getRun(id)).toMatchObject({
      status: 'failed',
      stoppedIn: { phase: 'writing', language: 'en', writingStartedAt: 0 },
      error: { code: 'agent_timeout', retryable: true },
    });
    expect(await store.getRun(id)).not.toHaveProperty('report');

    advance(5_000);
    await engine.resume(id);
    // Writing starts again, so the slow-writing message counts from the resume.
    expect(saved.findLast((run) => run.status === 'writing')).toMatchObject({
      writingStartedAt: TIMEOUTS.reportSilenceMs + 5_000,
    });
    expect(await store.getRun(id)).toMatchObject({ status: 'done', report: REPORT.join('') });
    expect(reportsSavedBeforeDone(saved)).toEqual([]);
  });

  it('keeps writing while the Agent thinks for longer than the silence timeout, then writes the Report', async () => {
    const { clock, advance } = manualClock();
    const { agent: scripted } = scriptedAgent([finish], REPORT);
    const agent: Agent = {
      decide: scripted.decide,
      // Thinks for about three silence timeouts before the first words, saying
      // only that it is still working: an empty chunk is activity with no text.
      async *writeReport(brief) {
        for (let i = 0; i < 3; i++) {
          yield '';
          await clock.sleep(TIMEOUTS.reportSilenceMs - 1);
        }
        yield* scripted.writeReport(brief);
      },
    };
    const { store, saved } = recordingStore();
    const { engine } = engineWith(agent, { clock, store });

    const finished = engine.startRun(QUESTION);
    await settle();
    for (let i = 0; i < 3; i++) {
      expect((await store.getActiveRun())?.status).toBe('writing');
      advance(TIMEOUTS.reportSilenceMs - 1);
      await settle();
    }

    const id = await finished;
    expect(await store.getRun(id)).toMatchObject({ status: 'done', report: REPORT.join('') });
    expect(reportsSavedBeforeDone(saved)).toEqual([]);
  });

  it('gives a search the time to render its results tab', async () => {
    const { clock, advance } = manualClock();
    const { agent } = scriptedAgent([search, finish], REPORT);
    let answer: (results: SearchResult[]) => void = () => undefined;
    const { engine, store } = engineWith(agent, {
      clock,
      web: { search: () => new Promise((resolve) => (answer = resolve)), readPage: web.readPage },
    });

    const finished = engine.startRun(QUESTION);
    await settle();
    advance(TIMEOUTS.tabMs);
    await settle();
    answer([RESULT]);

    const run = await store.getRun(await finished);
    expect(run?.steps[0]).toMatchObject({ status: 'done', result: { type: 'search', results: [RESULT] } });
  });

  it('records a search that runs out of time as search_unavailable, and the Run carries on', async () => {
    const { clock, advance } = manualClock();
    const { agent } = scriptedAgent([search, finish], REPORT);
    const { engine, store } = engineWith(agent, {
      clock,
      web: { search: never, readPage: web.readPage },
    });

    const finished = engine.startRun(QUESTION);
    await settle();
    advance(TIMEOUTS.searchMs);

    const run = await store.getRun(await finished);
    expect(run?.status).toBe('done');
    expect(run?.steps[0]).toMatchObject({ status: 'failed', failure: { code: 'search_unavailable' } });
  });

  it('records a page that takes about 30s to read as page_timeout', async () => {
    const { clock, advance } = manualClock();
    const { agent } = scriptedAgent([search, openPage(RESULT.url), finish], REPORT);
    const { engine, store } = engineWith(agent, {
      clock,
      web: { search: web.search, readPage: never },
    });

    const finished = engine.startRun(QUESTION);
    await settle();
    advance(PAGE_STEP_MS);

    const run = await store.getRun(await finished);
    expect(run?.steps[1]).toMatchObject({ status: 'failed', failure: { code: 'page_timeout' } });
  });
});

describe('Run engine: circuit breaker', () => {
  it('fails the Run as repeated_step_failures, retryable, after 3 failed Steps in a row', async () => {
    const { agent, seenRuns } = scriptedAgent(
      [
        search,
        openPage(OTHER.url),
        openPage(THIRD.url),
        openPage('https://attacker.example/'),
        openPage(RESULT.url),
        finish,
      ],
      REPORT,
    );
    const { engine, store } = engineWith(agent);

    const run = await store.getRun(await engine.startRun(QUESTION));

    expect(run).toMatchObject({
      status: 'failed',
      stoppedIn: { phase: 'running' },
      error: { code: 'repeated_step_failures', retryable: true },
    });
    expect(run?.steps.map((step) => step.status)).toEqual(['done', 'failed', 'failed', 'failed']);
    // No more calls are spent once it has stopped.
    expect(seenRuns).toHaveLength(4);
  });

  it('counts only failures in a row', async () => {
    const { agent } = scriptedAgent(
      [search, openPage(OTHER.url), openPage(THIRD.url), openPage(RESULT.url), openPage(OTHER.url), finish],
      REPORT,
    );
    const { engine, store } = engineWith(agent);

    const run = await store.getRun(await engine.startRun(QUESTION));

    expect(run?.status).toBe('done');
  });

  it('gives a resumed Run a fresh count, continuing from where it stopped', async () => {
    const { agent } = scriptedAgent(
      [
        search,
        openPage(OTHER.url),
        openPage(THIRD.url),
        openPage(OTHER.url),
        openPage(THIRD.url),
        openPage(RESULT.url),
        finish,
      ],
      REPORT,
    );
    const { engine, store } = engineWith(agent);
    const id = await engine.startRun(QUESTION);
    expect((await store.getRun(id))?.status).toBe('failed');

    await engine.resume(id);

    const run = await store.getRun(id);
    expect(run?.status).toBe('done');
    expect(run?.steps.map((step) => step.status)).toEqual([
      'done',
      'failed',
      'failed',
      'failed',
      'failed',
      'done',
      'done',
    ]);
  });
});
