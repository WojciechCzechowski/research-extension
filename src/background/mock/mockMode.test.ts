import { describe, expect, it } from 'vitest';
import { inMemoryStore, onlineNetwork, testClock } from '../../test/fakes';
import { createRunEngine } from '../engine';
import { createMockAgent } from './mockAgent';
import { createMockWeb } from './mockWeb';

function mockEngine() {
  const clock = testClock();
  const store = inMemoryStore();
  const engine = createRunEngine({
    agent: createMockAgent(clock),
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
