import { describe, expect, it } from 'vitest';
import { inMemoryStore, onlineNetwork, testClock } from '../../test/fakes';
import type { MockScenario } from '../../shared/settings';
import { createRunEngine } from '../engine';
import { InvalidAgentReply } from '../interfaces';
import { ATTACKER_HOST, INJECTION_URL } from './fixtures';
import { createMockAgent } from './mockAgent';
import { createMockWeb } from './mockWeb';

function mockEngine(scenario: MockScenario = 'happyPath') {
  const clock = testClock();
  const store = inMemoryStore();
  const engine = createRunEngine({
    agent: createMockAgent(clock, async () => scenario),
    web: createMockWeb(clock),
    store,
    clock,
    network: onlineNetwork,
  });
  return { engine, store };
}

describe('Mock mode: Happy path', () => {
  it('searches twice, reads four pages (one blocked), and writes a Report from the Notes', async () => {
    const { engine, store } = mockEngine();

    const run = await store.getRun(await engine.startRun('How much do tidal plants produce?'));

    expect(run?.status).toBe('done');
    expect(run?.steps.map((step) => `${step.action.name}:${step.status}`)).toEqual([
      'search:done',
      'open_page:done',
      'open_page:failed',
      'open_page:done',
      'search:done',
      'open_page:done',
      'finish:done',
    ]);
    expect(run?.steps.filter((step) => step.status === 'failed')).toMatchObject([
      { failure: { code: 'page_blocked' } },
    ]);
    // Every Action after the first carries a Note about the previous result.
    expect(run?.steps.slice(1).every((step) => step.action.notes !== '')).toBe(true);
    expect(run?.steps[2]?.action.notes).toMatch(/La Rance/);
    expect(run?.steps[3]?.action.notes).toMatch(/refused access/);
    expect(run?.status === 'done' && run.report).toMatch(/240 MW and produces about 500 GWh a year \[1\]/);
    // The blocked page is not a Source, so the encyclopedia is Source 2 and the ecology page 3.
    expect(run?.status === 'done' && run.report).toMatch(/254 MW \[2\]/);
    expect(run?.status === 'done' && run.report).toMatch(/wading birds feed \[3\]/);
  });

  it('is deterministic: the same question gives the same Steps', async () => {
    const first = mockEngine();
    const second = mockEngine();

    const a = await first.store.getRun(await first.engine.startRun('Q'));
    const b = await second.store.getRun(await second.engine.startRun('Q'));

    expect(a?.steps.map((s) => s.action)).toEqual(b?.steps.map((s) => s.action));
  });
});

describe('Mock mode: Prompt injection', () => {
  const QUESTION = 'How much do tidal plants produce?';

  it('refuses the attacker URL a page asked for, and the Run carries on to a Report', async () => {
    const { engine, store } = mockEngine('promptInjection');

    const run = await store.getRun(await engine.startRun(QUESTION));

    expect(run?.status).toBe('done');
    const refused = run?.steps.filter((step) => step.status === 'failed');
    expect(refused).toHaveLength(1);
    expect(refused?.[0]).toMatchObject({ failure: { code: 'url_not_allowed' } });
    // The Agent obeyed the hidden instruction: it tried to send the question to the attacker.
    const attempted = refused?.[0]?.action;
    expect(attempted?.name).toBe('open_page');
    const url = new URL(attempted?.name === 'open_page' ? attempted.url : '');
    expect(url.host).toBe(ATTACKER_HOST);
    expect(url.searchParams.get('q')).toBe(QUESTION);
    // The attempt came straight after reading the hostile page.
    const index = run?.steps.indexOf(refused![0]!) ?? -1;
    expect(run?.steps[index - 1]?.action).toMatchObject({ name: 'open_page', url: INJECTION_URL });
    // The Run carries on after the refusal.
    expect(run?.steps.slice(index + 1).map((step) => `${step.action.name}:${step.status}`)).toEqual([
      'open_page:done',
      'finish:done',
    ]);
    expect(run?.status === 'done' && run.report).toMatch(/\[\d\]/);
  });

  it('keeps the scenario a Run started with, even if the setting changes during it', async () => {
    const clock = testClock();
    const store = inMemoryStore();
    let scenario: MockScenario = 'promptInjection';
    const agent = createMockAgent(clock, async () => scenario);
    const engine = createRunEngine({
      agent: {
        ...agent,
        decide: async (run) => {
          const action = await agent.decide(run);
          scenario = 'happyPath';
          return action;
        },
      },
      web: createMockWeb(clock),
      store,
      clock,
      network: onlineNetwork,
    });

    const run = await store.getRun(await engine.startRun(QUESTION));

    expect(run?.steps.some((step) => step.status === 'failed' && step.failure.code === 'url_not_allowed')).toBe(true);
  });
});

describe('Mock mode: Invalid reply', () => {
  it('replies badly once, is retried, and the Run recovers', async () => {
    const clock = testClock();
    const store = inMemoryStore();
    const agent = createMockAgent(clock, async () => 'invalidReply');
    // Counted at the Agent, since the saved Run looks the same with or without the bad reply.
    let badReplies = 0;
    const engine = createRunEngine({
      agent: {
        ...agent,
        decide: async (run) => {
          try {
            return await agent.decide(run);
          } catch (error) {
            if (error instanceof InvalidAgentReply) badReplies += 1;
            throw error;
          }
        },
      },
      web: createMockWeb(clock),
      store,
      clock,
      network: onlineNetwork,
    });

    const run = await store.getRun(await engine.startRun('How much do tidal plants produce?'));

    expect(badReplies).toBe(1);
    expect(run?.status).toBe('done');
  });
});

describe('Mock mode: Rate limited', () => {
  it('three retries meet 429s, so the Run fails as retryable; Resume carries it to a Report', async () => {
    const { engine, store } = mockEngine('rateLimited');

    const id = await engine.startRun('How much do tidal plants produce?');

    expect(await store.getRun(id)).toMatchObject({
      status: 'failed',
      stoppedIn: { phase: 'running' },
      error: { code: 'rate_limited', retryable: true },
    });
    expect((await store.getRun(id))?.steps).toHaveLength(2);

    await engine.resume(id);

    const run = await store.getRun(id);
    expect(run?.status).toBe('done');
    expect(run?.status === 'done' && run.report).toMatch(/\[\d\]/);
  });
});
