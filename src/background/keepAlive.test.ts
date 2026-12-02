import { describe, expect, it } from 'vitest';
import { RUN_SCHEMA_VERSION, type Run } from '../shared/run';
import { inMemoryStore } from '../test/fakes';
import { KEEP_ALIVE_ALARM, keepAliveWhileActive, startKeepAlive, type Alarms } from './keepAlive';

function fakeAlarms() {
  const scheduled = new Map<string, number | undefined>();
  const alarms: Alarms = {
    async create(name, info) {
      scheduled.set(name, info.periodInMinutes);
    },
    async clear(name) {
      return scheduled.delete(name);
    },
  };
  return { alarms, scheduled };
}

const run = (status: 'running' | 'done'): Run =>
  status === 'running'
    ? { schemaVersion: RUN_SCHEMA_VERSION, id: 'r1', question: 'q', createdAt: 0, status, steps: [] }
    : {
        schemaVersion: RUN_SCHEMA_VERSION,
        id: 'r1',
        question: 'q',
        createdAt: 0,
        status,
        steps: [],
        language: 'en',
        report: 'Report',
      };

describe('Keep-alive alarm', () => {
  it('wakes the service worker about every 30 seconds once a Run starts', async () => {
    const { alarms, scheduled } = fakeAlarms();

    await startKeepAlive(alarms);

    expect(scheduled.get(KEEP_ALIVE_ALARM)).toBe(0.5);
  });

  it('keeps going while a Run is active and stops once no Run is', async () => {
    const { alarms, scheduled } = fakeAlarms();
    const store = inMemoryStore();
    await store.addRun(run('running'));

    await keepAliveWhileActive(alarms, store);
    expect(scheduled.has(KEEP_ALIVE_ALARM)).toBe(true);

    await store.saveRun(run('done'));
    await keepAliveWhileActive(alarms, store);
    expect(scheduled.has(KEEP_ALIVE_ALARM)).toBe(false);
  });
});
