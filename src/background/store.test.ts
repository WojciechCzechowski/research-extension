import { describe, expect, it } from 'vitest';
import { RUN_INDEX_KEY, RUN_SCHEMA_VERSION, runKey, type Run } from '../shared/run';
import { createMemoryStorageArea } from '../test/memoryStorageArea';
import { createStorageStore } from './store';
import { TEST_AGENT } from '../test/testAgent';

const run: Run = {
  schemaVersion: RUN_SCHEMA_VERSION,
  agent: TEST_AGENT,
  id: 'r1',
  question: 'q',
  createdAt: 0,
  status: 'running',
  steps: [],
};

describe('Store', () => {
  it('reads back a Run it saved and lists it in the index once', async () => {
    const area = createMemoryStorageArea();
    const store = createStorageStore(area);

    await store.addRun(run);
    await store.saveRun({ ...run, question: 'changed' });

    expect(await store.getRun('r1')).toEqual({ ...run, question: 'changed' });
    expect(await area.get(RUN_INDEX_KEY)).toEqual({ [RUN_INDEX_KEY]: ['r1'] });
  });

  it.each([
    ['a damaged Run', { ...run, steps: 'not a list' }],
    ['a Run from another schema version', { ...run, schemaVersion: 99 }],
    ['nothing', undefined],
  ])('reads %s as missing', async (_, stored) => {
    const area = createMemoryStorageArea();
    await area.set({ [runKey('r1')]: stored });

    expect(await createStorageStore(area).getRun('r1')).toBeUndefined();
  });
});
