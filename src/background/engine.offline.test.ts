import { describe, expect, it } from 'vitest';
import type { Action } from '../shared/contract';
import { TIMEOUTS } from '../shared/limits';
import {
  fakeWeb,
  inMemoryStore,
  manualClock,
  recordingStore,
  reportsSavedBeforeDone,
  scriptedAgent,
  testClock,
  toggleableNetwork,
} from '../test/fakes';
import { createRunEngine } from './engine';
import { AgentFailure, WebFailure, type Agent, type Web } from './interfaces';

// Offline → paused → automatic continue (ADR 0008, ADR 0012).

const QUESTION = 'How much energy do tidal power plants produce?';
const RESULT = { title: 'Tidal power', url: 'https://example.org/tidal', snippet: 's' };
const PAGE = { title: 'Tidal power', text: 'La Rance produces about 500 GWh a year.' };
const search: Action = { name: 'search', query: 'tidal', notes: '' };
const open: Action = { name: 'open_page', url: RESULT.url, notes: 'Looks relevant.' };
const finish: Action = { name: 'finish', language: 'en', notes: 'About 500 GWh a year.' };
const REPORT = ['Tidal plants ', 'produce modest ', 'amounts of energy.'];

const web = fakeWeb({ tidal: [RESULT] }, { [RESULT.url]: PAGE });

function setup(agent: Agent, engineWeb: Web = web) {
  const network = toggleableNetwork();
  const { store, saved } = recordingStore();
  const engine = createRunEngine({ agent, web: engineWeb, store, clock: testClock(), network });
  return { network, store, saved, engine };
}

describe('Offline and back online', () => {
  it('pauses a running Run when the network drops and carries on when it is back', async () => {
    const { agent } = scriptedAgent([search, open, finish], REPORT);
    const { network, store, engine } = setup(agent, {
      search: web.search,
      readPage: async (url) => {
        network.setOnline(false);
        return web.readPage(url);
      },
    });

    const id = await engine.startRun(QUESTION);
    expect(await store.getRun(id)).toMatchObject({
      status: 'paused',
      stoppedIn: { phase: 'running' },
    });
    expect((await store.getRun(id))?.steps.map((step) => step.status)).toEqual(['done', 'done']);

    // The alarm fires while still offline: nothing changes.
    await engine.continueActiveRun();
    expect((await store.getRun(id))?.status).toBe('paused');

    network.setOnline(true);
    await engine.continueActiveRun();
    expect(await store.getRun(id)).toMatchObject({ status: 'done', report: REPORT.join('') });
  });

  it('pauses a writing Run and writes the Report again from the start when back online', async () => {
    const { agent } = scriptedAgent([search, finish], REPORT);
    const { network, store, saved, engine } = setup({
      decide: agent.decide,
      async *writeReport() {
        yield REPORT[0] ?? '';
        network.setOnline(false);
        yield REPORT[1] ?? '';
        yield REPORT[2] ?? '';
      },
    });

    const id = await engine.startRun(QUESTION);
    expect(await store.getRun(id)).toMatchObject({
      status: 'paused',
      stoppedIn: { phase: 'writing', language: 'en' },
    });
    // The text that had arrived is dropped, never saved.
    expect(reportsSavedBeforeDone(saved)).toEqual([]);

    // The alarm fires while still offline: nothing changes.
    await engine.continueActiveRun();
    expect((await store.getRun(id))?.status).toBe('paused');

    network.setOnline(true);
    const second = scriptedAgent([], REPORT);
    const resumed = setupOn(store, network, second.agent);
    await resumed.continueActiveRun();
    expect(await store.getRun(id)).toMatchObject({ status: 'done', report: REPORT.join('') });
  });

  it('pauses instead of failing when a decision fails with a connection error while offline', async () => {
    const network = toggleableNetwork();
    const store = inMemoryStore();
    const agent: Agent = {
      async decide() {
        network.setOnline(false);
        throw new AgentFailure('connection_error');
      },
      async *writeReport() {},
    };
    const engine = createRunEngine({ agent, web, store, clock: testClock(), network });

    const id = await engine.startRun(QUESTION);
    expect(await store.getRun(id)).toMatchObject({ status: 'paused', stoppedIn: { phase: 'running' } });
  });

  it('keeps a Step that failed only because the network dropped pending, and runs it again', async () => {
    const { agent } = scriptedAgent([search, open, finish], REPORT);
    let drop = true;
    const { network, store, engine } = setup(agent, {
      search: web.search,
      async readPage(url) {
        if (drop) {
          drop = false;
          network.setOnline(false);
          throw new WebFailure('page_timeout');
        }
        return web.readPage(url);
      },
    });
    const id = await engine.startRun(QUESTION);
    expect((await store.getRun(id))?.steps.map((step) => step.status)).toEqual(['done', 'pending']);

    network.setOnline(true);
    await engine.continueActiveRun();
    const run = await store.getRun(id);
    expect(run?.status).toBe('done');
    expect(run?.steps.map((step) => step.status)).toEqual(['done', 'done', 'done']);
  });

  it('pauses instead of failing when a decision times out while offline', async () => {
    const network = toggleableNetwork();
    const store = inMemoryStore();
    const clock = manualClock();
    const agent: Agent = {
      decide() {
        network.setOnline(false);
        // Once the engine has started its timer.
        queueMicrotask(() => clock.advance(TIMEOUTS.decisionMs));
        return new Promise<never>(() => {});
      },
      async *writeReport() {},
    };
    const engine = createRunEngine({ agent, web, store, clock: clock.clock, network });
    const id = await engine.startRun(QUESTION);
    expect(await store.getRun(id)).toMatchObject({ status: 'paused', stoppedIn: { phase: 'running' } });
  });

  it('can be cancelled while paused', async () => {
    const { agent } = scriptedAgent([search, finish], REPORT);
    const { network, store, engine } = setup(agent, {
      search: async (query) => {
        network.setOnline(false);
        return web.search(query);
      },
      readPage: web.readPage,
    });
    const id = await engine.startRun(QUESTION);
    expect((await store.getRun(id))?.status).toBe('paused');

    await engine.cancel();
    expect((await store.getRun(id))?.status).toBe('cancelled');
  });
});

function setupOn(store: ReturnType<typeof inMemoryStore>, network: ReturnType<typeof toggleableNetwork>, agent: Agent) {
  return createRunEngine({ agent, web, store, clock: testClock(), network });
}
