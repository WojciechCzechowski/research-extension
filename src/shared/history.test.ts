import { describe, expect, it } from 'vitest';
import { historyOf } from './history';
import { RUN_INDEX_KEY, RUN_SCHEMA_VERSION, runKey, type Run } from './run';

const run = (id: string): Run => ({
  schemaVersion: RUN_SCHEMA_VERSION,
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

  it('is empty without a valid index', () => {
    expect(historyOf({})).toEqual([]);
    expect(historyOf({ [RUN_INDEX_KEY]: 'nope' })).toEqual([]);
  });
});
