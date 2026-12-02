import { describe, expect, it } from 'vitest';
import { RUN_SCHEMA_VERSION, type Run } from '../shared/run';
import type { Mode } from '../shared/settings';
import type { Action } from '../shared/contract';
import type { Agent } from './interfaces';
import { createModeAgent } from './modeAgent';
import { TEST_AGENT } from '../test/testAgent';

function namedAgent(name: string): Agent {
  return {
    async decide(): Promise<Action> {
      return { name: 'search', query: name, notes: '' };
    },
    async *writeReport() {
      yield name;
    },
  };
}

const run = (id: string): Run => ({
  schemaVersion: RUN_SCHEMA_VERSION,
  agent: TEST_AGENT,
  id,
  question: 'Q',
  createdAt: 0,
  status: 'running',
  steps: [],
});

describe('Mode agent', () => {
  it('keeps each Run with the mode it started in, for decisions and the Report', async () => {
    let mode: Mode = 'ownKey';
    const agent = createModeAgent({ mock: namedAgent('mock'), ownKey: namedAgent('ownKey') }, async () => mode);

    expect(await agent.decide(run('a'))).toMatchObject({ query: 'ownKey' });
    mode = 'mock';
    expect(await agent.decide(run('a'))).toMatchObject({ query: 'ownKey' });
    expect(await agent.decide(run('b'))).toMatchObject({ query: 'mock' });

    const chunks: string[] = [];
    for await (const chunk of agent.writeReport({ runId: 'a', question: 'Q', language: 'en', notes: [], sources: [] }))
      chunks.push(chunk);
    expect(chunks).toEqual(['ownKey']);
  });
});
