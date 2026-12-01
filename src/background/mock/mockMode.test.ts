import { describe, expect, it } from 'vitest';
import { inMemoryStore, onlineNetwork, testClock } from '../../test/fakes';
import { createRunEngine } from '../engine';
import { fixturePages } from './fixtures';
import { createMockAgent } from './mockAgent';
import { createMockWeb } from './mockWeb';

describe('Mock mode', () => {
  it('searches once, reads one fixture page, and writes a Report from its Notes', async () => {
    const clock = testClock();
    const store = inMemoryStore();
    const engine = createRunEngine({
      agent: createMockAgent(clock),
      web: createMockWeb(clock),
      store,
      clock,
      network: onlineNetwork,
    });

    const run = await store.getRun(await engine.startRun('How much do tidal plants produce?'));

    expect(run?.status).toBe('done');
    expect(run?.steps.map((step) => step.action.name)).toEqual(['search', 'open_page', 'finish']);
    const [page] = Object.values(fixturePages);
    expect(run?.status === 'done' && run.report).toContain(page?.text);
  });
});
