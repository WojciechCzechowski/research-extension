import { describe, expect, it } from 'vitest';
import type { Action } from '../shared/contract';
import { RUN_SCHEMA_VERSION, type Run } from '../shared/run';
import { createMemoryStorageArea } from '../test/memoryStorageArea';
import {
  fakeWeb,
  inMemoryStore,
  onlineNetwork,
  recordingStore,
  reportsSavedBeforeDone,
  scriptedAgent,
  testClock,
  toggleableNetwork,
} from '../test/fakes';
import { createRunEngine } from './engine';
import type { Agent, Store, Web } from './interfaces';
import { recoverOnStart } from './recovery';
import { TEST_AGENT } from '../test/testAgent';

// Recovery (ADR 0006). A second engine on the same Store stands in for the
// service worker starting again after the browser stopped it.

const QUESTION = 'How much energy do tidal power plants produce?';
const RESULT = { title: 'Tidal power', url: 'https://example.org/tidal', snippet: 's' };
const PAGE = { title: 'Tidal power', text: 'La Rance produces about 500 GWh a year.' };
const search: Action = { name: 'search', query: 'tidal', notes: '' };
const open: Action = { name: 'open_page', url: RESULT.url, notes: 'The entry looks relevant.' };
const finish: Action = { name: 'finish', language: 'en', notes: 'About 500 GWh a year.' };
const REPORT = ['Tidal plants ', 'produce modest ', 'amounts of energy.'];

const web = fakeWeb({ tidal: [RESULT] }, { [RESULT.url]: PAGE });
const never = () => new Promise<never>(() => {});

// A Web that never answers when asked to read a page: the service worker
// stops while the Step is being carried out.
const webStoppingOnPage: Web = { search: web.search, readPage: never };

function engineOn(store: Store, agent: Agent, engineWeb: Web = web, clock = testClock()) {
  return createRunEngine({ agent, web: engineWeb, store, clock, network: onlineNetwork });
}

// Lets the first engine's pending work reach the Store.
async function settle() {
  for (let i = 0; i < 20; i++) await Promise.resolve();
  await new Promise((resolve) => setTimeout(resolve, 0));
}

// Starts a Run on a first engine that then stops at the point the Agent or
// Web given to it hangs, and gives back the Store it left behind.
async function runStoppedPartWay(agent: Agent, engineWeb: Web = web) {
  const { store, saved } = recordingStore();
  void engineOn(store, agent, engineWeb).startRun(QUESTION);
  await settle();
  const run = await store.getActiveRun();
  if (!run) throw new Error('The first engine saved no active Run');
  return { store, saved, run };
}

// An Agent whose Report stream sends one chunk and then never another.
function agentStoppingInReport(actions: Action[]): Agent {
  const { agent } = scriptedAgent(actions, REPORT);
  return {
    decide: agent.decide,
    async *writeReport() {
      yield REPORT[0] ?? '';
      await never();
    },
  };
}

const stepSummary = (run: Run | undefined) =>
  run?.steps.map((step) => `${step.action.name}:${step.status}`);

describe('Recovery after the service worker stops', () => {
  it('runs a pending Step again and carries the Run through to its Report', async () => {
    const first = scriptedAgent([search, open], []);
    const { store, run } = await runStoppedPartWay(first.agent, webStoppingOnPage);
    expect(stepSummary(run)).toEqual(['search:done', 'open_page:pending']);

    const second = scriptedAgent([finish], REPORT);
    await engineOn(store, second.agent).continueActiveRun();

    const recovered = await store.getRun(run.id);
    expect(recovered).toMatchObject({ status: 'done', report: REPORT.join('') });
    expect(stepSummary(recovered)).toEqual(['search:done', 'open_page:done', 'finish:done']);
    expect(recovered?.steps[1]).toMatchObject({ result: { type: 'page', ...PAGE } });
    // The Agent is not asked again for the Action it had already chosen.
    expect(second.seenRuns.map(stepSummary)).toEqual([['search:done', 'open_page:done']]);
  });

  it('starts an interrupted Report over instead of adding to it', async () => {
    const { store, saved, run } = await runStoppedPartWay(agentStoppingInReport([search, finish]));
    expect(run).toMatchObject({ status: 'writing', writingStartedAt: 1_000 });

    const second = scriptedAgent([], REPORT);
    await engineOn(store, second.agent, web, testClock(60_000)).continueActiveRun();

    const recovered = await store.getRun(run.id);
    expect(recovered).toMatchObject({ status: 'done', report: REPORT.join('') });
    // Writing started again, and the text that had arrived when it stopped
    // was never saved (ADR 0013).
    expect(saved.findLast((run) => run.status === 'writing')).toMatchObject({ writingStartedAt: 60_000 });
    expect(reportsSavedBeforeDone(saved)).toEqual([]);
    expect(stepSummary(recovered)).toEqual(['search:done', 'finish:done']);
    expect(second.seenBriefs).toHaveLength(1);
  });

  it('asks the Agent again when it stopped while a decision was being made', async () => {
    const first = scriptedAgent([search], []);
    const stopsAtSecondDecision: Agent = {
      decide: (run) => (run.steps.length === 0 ? first.agent.decide(run) : never()),
      writeReport: first.agent.writeReport,
    };
    const { store, run } = await runStoppedPartWay(stopsAtSecondDecision);
    expect(stepSummary(run)).toEqual(['search:done']);

    const second = scriptedAgent([finish], REPORT);
    await engineOn(store, second.agent).continueActiveRun();

    expect(await store.getRun(run.id)).toMatchObject({ status: 'done' });
    expect(second.seenRuns.map(stepSummary)).toEqual([['search:done']]);
  });

  it('does not work on a Run twice when woken while already working on it', async () => {
    const store = inMemoryStore();
    let decisions = 0;
    let release!: () => void;
    const held = new Promise<void>((resolve) => (release = resolve));
    const { agent: scripted } = scriptedAgent([finish], REPORT);
    const agent: Agent = {
      async decide(run) {
        decisions += 1;
        await held;
        return scripted.decide(run);
      },
      writeReport: scripted.writeReport,
    };
    const engine = engineOn(store, agent);
    const started = engine.startRun(QUESTION);
    await settle();

    await engine.continueActiveRun();
    release();
    const runId = await started;

    expect(decisions).toBe(1);
    expect(await store.getRun(runId)).toMatchObject({ status: 'done' });
  });

  it('leaves a paused Run as it is while the browser is still offline', async () => {
    const store = inMemoryStore();
    const paused: Run = {
      schemaVersion: RUN_SCHEMA_VERSION,
      agent: TEST_AGENT,
      id: 'r1',
      question: QUESTION,
      createdAt: 0,
      status: 'paused',
      stoppedIn: { phase: 'running' },
      steps: [],
    };
    await store.addRun(paused);
    const { agent } = scriptedAgent([], []);

    await createRunEngine({
      agent,
      web,
      store,
      clock: testClock(),
      network: toggleableNetwork(false),
    }).continueActiveRun();

    expect(await store.getRun('r1')).toEqual(paused);
  });
});

describe('Recovery after the browser restarts', () => {
  it('marks the active Run as interrupted, keeping its Steps and the phase it was in', async () => {
    const { store, run } = await runStoppedPartWay(
      scriptedAgent([search, open], []).agent,
      webStoppingOnPage,
    );

    await engineOn(store, scriptedAgent([], []).agent).interruptActiveRun();

    const interrupted = await store.getRun(run.id);
    expect(interrupted).toMatchObject({ status: 'interrupted', stoppedIn: { phase: 'running' } });
    expect(stepSummary(interrupted)).toEqual(['search:done', 'open_page:pending']);
    expect(await store.getActiveRun()).toBeUndefined();
  });

  it('continues research on Resume, running the pending Step again', async () => {
    const { store, run } = await runStoppedPartWay(
      scriptedAgent([search, open], []).agent,
      webStoppingOnPage,
    );
    const second = scriptedAgent([finish], REPORT);
    const engine = engineOn(store, second.agent);
    await engine.interruptActiveRun();

    await engine.resume(run.id);

    const resumed = await store.getRun(run.id);
    expect(resumed).toMatchObject({ status: 'done', report: REPORT.join('') });
    expect(stepSummary(resumed)).toEqual(['search:done', 'open_page:done', 'finish:done']);
  });

  it('writes the Report again on Resume without repeating the research', async () => {
    const { store, run } = await runStoppedPartWay(agentStoppingInReport([search, finish]));
    const second = scriptedAgent([], REPORT);
    const engine = engineOn(store, second.agent);
    await engine.interruptActiveRun();
    expect(await store.getRun(run.id)).toMatchObject({
      status: 'interrupted',
      stoppedIn: { phase: 'writing', language: 'en' },
    });
    expect(await store.getRun(run.id)).not.toHaveProperty('report');

    await engine.resume(run.id);

    expect(await store.getRun(run.id)).toMatchObject({
      status: 'done',
      language: 'en',
      report: REPORT.join(''),
    });
    expect(second.seenRuns).toEqual([]);
  });

  it('resumes a retryable failed Run, but not one that cannot help', async () => {
    const store = inMemoryStore();
    const failed = (id: string, retryable: boolean): Run => ({
      schemaVersion: RUN_SCHEMA_VERSION,
      agent: TEST_AGENT,
      id,
      question: QUESTION,
      createdAt: 0,
      status: 'failed',
      stoppedIn: { phase: 'running' },
      error: { code: retryable ? 'rate_limited' : 'auth_failed', retryable },
      steps: [],
    });
    await store.addRun(failed('stuck', false));
    await store.addRun(failed('retry', true));
    const engine = engineOn(store, scriptedAgent([finish], REPORT).agent);

    await expect(engine.resume('stuck')).rejects.toThrow();
    await engine.resume('retry');

    expect(await store.getRun('stuck')).toMatchObject({ status: 'failed' });
    expect(await store.getRun('retry')).toMatchObject({ status: 'done' });
  });

  it('does not resume a Run while another Run is active', async () => {
    const { store, run } = await runStoppedPartWay(
      scriptedAgent([search, open], []).agent,
      webStoppingOnPage,
    );
    const engine = engineOn(store, scriptedAgent([], []).agent);
    await engine.interruptActiveRun();
    const active: Run = {
      schemaVersion: RUN_SCHEMA_VERSION,
      agent: TEST_AGENT,
      id: 'active',
      question: 'Another question',
      createdAt: 0,
      status: 'paused',
      stoppedIn: { phase: 'running' },
      steps: [],
    };
    await store.addRun(active);

    await expect(engine.resume(run.id)).rejects.toThrow(/already active/);
    expect(await store.getRun(run.id)).toMatchObject({ status: 'interrupted' });
  });

  it('does not resume a Run that is done', async () => {
    const { agent } = scriptedAgent([finish], REPORT);
    const store = inMemoryStore();
    const engine = engineOn(store, agent);
    const runId = await engine.startRun(QUESTION);

    await expect(engine.resume(runId)).rejects.toThrow();
    expect(await store.getRun(runId)).toMatchObject({ status: 'done' });
  });
});

describe('Service-worker start', () => {
  it('interrupts the active Run when the browser has just started', async () => {
    const { store, run } = await runStoppedPartWay(
      scriptedAgent([search, open], []).agent,
      webStoppingOnPage,
    );
    const session = createMemoryStorageArea(); // emptied by the browser restart

    await recoverOnStart(engineOn(store, scriptedAgent([], []).agent), session);

    expect(await store.getRun(run.id)).toMatchObject({ status: 'interrupted' });
  });

  it('continues the active Run when only the service worker was stopped', async () => {
    const { store, run } = await runStoppedPartWay(
      scriptedAgent([search, open], []).agent,
      webStoppingOnPage,
    );
    const session = createMemoryStorageArea();
    // The first service worker of this browser session ran earlier.
    await recoverOnStart(engineOn(inMemoryStore(), scriptedAgent([], []).agent), session);

    await recoverOnStart(engineOn(store, scriptedAgent([finish], REPORT).agent), session);

    await expect.poll(async () => (await store.getRun(run.id))?.status).toBe('done');
  });
});

// Waking the service worker checks for a Run to continue. A Start that arrives
// in that moment (often the very message that woke it) must not be refused as
// if a Run were active.
describe('Start while the service worker checks for a Run to continue', () => {
  // A Store whose reads of the active Run wait until released.
  function slowActiveRunStore(inner: Store = inMemoryStore()) {
    let release!: () => void;
    const released = new Promise<void>((resolve) => (release = resolve));
    const store: Store = {
      ...inner,
      getActiveRun: async () => {
        await released;
        return inner.getActiveRun();
      },
    };
    return { store, release };
  }

  it('starts the Run once the check finds nothing to continue', async () => {
    const { store, release } = slowActiveRunStore();
    const { agent } = scriptedAgent([search, finish], REPORT);
    const engine = engineOn(store, agent);

    const woke = engine.continueActiveRun();
    const started = engine.startRun(QUESTION);
    release();

    await woke;
    const id = await started;
    expect(await store.getRun(id)).toMatchObject({ status: 'done', report: REPORT.join('') });
  });

  it('still refuses a Start when the check finds a Run to continue', async () => {
    const { store: inner } = await runStoppedPartWay(
      scriptedAgent([search, open, finish], REPORT).agent,
      webStoppingOnPage,
    );
    const { store, release } = slowActiveRunStore(inner);
    const engine = engineOn(store, scriptedAgent([open, finish], REPORT).agent);

    const woke = engine.continueActiveRun();
    const started = engine.startRun('Another question');
    release();

    await expect(started).rejects.toThrow('already active');
    await woke;
  });
});
