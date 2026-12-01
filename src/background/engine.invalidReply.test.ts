import { describe, expect, it, vi } from 'vitest';
import type { Action } from '../shared/contract';
import { fakeWeb, inMemoryStore, onlineNetwork, scriptedAgent, testClock } from '../test/fakes';
import { createRunEngine } from './engine';
import { InvalidAgentReply, type Agent } from './interfaces';

const QUESTION = 'How much energy do tidal power plants produce?';
const search: Action = { name: 'search', query: 'tidal', notes: '' };
const finish: Action = { name: 'finish', language: 'en', notes: '' };

// An Agent whose decisions reply badly (no tool call, or one that fails
// validation) at the given decision numbers, counting from 1.
function agentReplyingInvalidlyAt(badDecisions: number[]) {
  const { agent: scripted, seenRuns } = scriptedAgent([search, finish], ['Report.']);
  let decisions = 0;
  const agent: Agent = {
    async decide(run) {
      decisions += 1;
      if (badDecisions.includes(decisions)) throw new InvalidAgentReply();
      return scripted.decide(run);
    },
    writeReport: (brief) => scripted.writeReport(brief),
  };
  return { agent, seenRuns };
}

function engineWith(agent: Agent) {
  const store = inMemoryStore();
  const engine = createRunEngine({
    agent,
    web: fakeWeb({ tidal: [] }, {}),
    store,
    clock: testClock(),
    network: onlineNetwork,
  });
  return { engine, store };
}

describe('Run engine: invalid Agent reply', () => {
  it('retries a bad reply once and the Run recovers', async () => {
    const { agent } = agentReplyingInvalidlyAt([1]);
    const { engine, store } = engineWith(agent);

    const run = await store.getRun(await engine.startRun(QUESTION));

    expect(run?.status).toBe('done');
    // The bad reply leaves no Step behind.
    expect(run?.steps.map((step) => step.action.name)).toEqual(['search', 'finish']);
  });

  it('fails the Run with a non-retryable invalid_agent_reply after two bad replies in a row', async () => {
    const { agent } = agentReplyingInvalidlyAt([1, 2]);
    const { engine, store } = engineWith(agent);

    const run = await store.getRun(await engine.startRun(QUESTION));

    expect(run).toMatchObject({
      status: 'failed',
      error: { code: 'invalid_agent_reply', retryable: false },
      steps: [],
    });
    expect(await store.getActiveRun()).toBeUndefined();
  });

  it('gives each decision its own retry: bad replies apart from each other do not fail the Run', async () => {
    const { agent } = agentReplyingInvalidlyAt([1, 3]);
    const { engine, store } = engineWith(agent);

    const run = await store.getRun(await engine.startRun(QUESTION));

    expect(run?.status).toBe('done');
  });

  it('leaves a Run the user cancelled during the retry cancelled', async () => {
    let release!: () => void;
    const gate = new Promise<void>((resolve) => (release = resolve));
    const { agent: scripted } = scriptedAgent([finish], []);
    const agent: Agent = {
      async decide() {
        await gate;
        throw new InvalidAgentReply();
      },
      writeReport: (brief) => scripted.writeReport(brief),
    };
    const { engine, store } = engineWith(agent);

    const finished = engine.startRun(QUESTION);
    await vi.waitFor(async () => expect(await store.getActiveRun()).toBeDefined());
    await engine.cancel();
    release();

    expect(await store.getRun(await finished)).toMatchObject({ status: 'cancelled' });
  });
});
