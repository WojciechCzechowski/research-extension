import { describe, expect, it } from 'vitest';
import { historyOf } from './history';
import { RUN_INDEX_KEY, RUN_SCHEMA_VERSION, runKey, type Run } from './run';
import { TEST_AGENT } from '../test/testAgent';

const run = (id: string): Run => ({
  schemaVersion: RUN_SCHEMA_VERSION,
  agent: TEST_AGENT,
  id,
  question: `q ${id}`,
  createdAt: 0,
  status: 'cancelled',
  steps: [],
});

describe('historyOf', () => {
  it('lists newest first and marks damaged Runs without dropping the rest', () => {
    const items = {
      [RUN_INDEX_KEY]: ['a', 'b', 'c', 'd', 'e'],
      [runKey('a')]: run('a'),
      [runKey('b')]: { ...run('b'), steps: 'not a list' },
      [runKey('c')]: { ...run('c'), schemaVersion: 99 },
      [runKey('d')]: undefined,
      [runKey('e')]: run('e'),
    };

    expect(historyOf(items)).toEqual([
      { id: 'e', damaged: false, run: run('e') },
      { id: 'd', damaged: true },
      { id: 'c', damaged: true },
      { id: 'b', damaged: true },
      { id: 'a', damaged: false, run: run('a') },
    ]);
  });

  it('lists Runs saved by earlier builds (schema version 1) as damaged, without migrating them', () => {
    // As version 1 saved them: no Agent, and a partial Report while writing.
    const v1 = { schemaVersion: 1, question: 'old', createdAt: 0, steps: [] };
    const items = {
      [RUN_INDEX_KEY]: ['done', 'writing', 'new'],
      [runKey('done')]: { ...v1, id: 'done', status: 'done', language: 'en', report: 'Old.' },
      [runKey('writing')]: { ...v1, id: 'writing', status: 'writing', language: 'en', report: 'Ol' },
      [runKey('new')]: run('new'),
    };

    expect(historyOf(items)).toEqual([
      { id: 'new', damaged: false, run: run('new') },
      { id: 'writing', damaged: true },
      { id: 'done', damaged: true },
    ]);
  });

  it('is empty without a valid index', () => {
    expect(historyOf({})).toEqual([]);
    expect(historyOf({ [RUN_INDEX_KEY]: 'nope' })).toEqual([]);
  });
});
