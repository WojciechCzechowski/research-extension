import { describe, expect, it } from 'vitest';
import { createKeepAlive, KEEP_ALIVE_ALARM, type Alarms } from './keepAlive';

function fakeAlarms() {
  const scheduled = new Map<string, number>();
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

describe('Keep-alive alarm', () => {
  it('wakes the service worker about every 30 seconds while a Run is active, and stops after', async () => {
    const { alarms, scheduled } = fakeAlarms();
    let active = true;
    const keepAlive = createKeepAlive(alarms, async () => active);

    await keepAlive.update();
    expect(scheduled.get(KEEP_ALIVE_ALARM)).toBe(0.5);

    active = false;
    await keepAlive.update();
    expect(scheduled.has(KEEP_ALIVE_ALARM)).toBe(false);
  });

  it('is not cleared by a slow update that found no Run once a Run has started', async () => {
    const { alarms, scheduled } = fakeAlarms();
    let release!: () => void;
    const slowCheck = new Promise<void>((resolve) => (release = resolve));
    const answers = [
      async () => {
        await slowCheck;
        return false; // read before the Run started
      },
      async () => true,
    ];
    const keepAlive = createKeepAlive(alarms, () => (answers.shift() ?? (async () => true))());

    const stale = keepAlive.update();
    const afterStart = keepAlive.update();
    release();
    await Promise.all([stale, afterStart]);

    expect(scheduled.has(KEEP_ALIVE_ALARM)).toBe(true);
  });
});
