import { describe, expect, it } from 'vitest';
import {
  createPanelPresence,
  PANEL_PORT_NAME,
  withFinishNotification,
  type Notifier,
} from './finishNotification';
import type { Run } from '../shared/run';
import type { Store } from './interfaces';

const base = { schemaVersion: 1 as const, id: 'r1', question: 'Why?', createdAt: 0, steps: [] };
const done: Run = { ...base, status: 'done', language: 'en', report: 'x' };

function setup(open: boolean) {
  const shown: Array<{ id: string; title: string; message: string }> = [];
  const saved: Run[] = [];
  const notifier: Notifier = { show: (n) => shown.push(n) };
  const store = { saveRun: async (r: Run) => void saved.push(r) } as unknown as Store;
  return { shown, saved, store: withFinishNotification(store, notifier, { isOpen: () => open }) };
}

describe('Finish notification', () => {
  it('is shown when a Run ends while the panel is closed', async () => {
    const { shown, store, saved } = setup(false);
    await store.saveRun(done);
    expect(saved).toEqual([done]);
    expect(shown).toEqual([{ id: 'r1', title: 'Why?', message: 'Your report is ready.' }]);
  });

  it('is not shown while the panel is open', async () => {
    const { shown, store } = setup(true);
    await store.saveRun(done);
    expect(shown).toEqual([]);
  });

  it('says when the Run stopped at a limit or failed', async () => {
    const a = setup(false);
    await a.store.saveRun({ ...done, stoppedAtLimit: 'pages' });
    expect(a.shown[0]?.message).toContain('page limit');
    const b = setup(false);
    await b.store.saveRun({
      ...base,
      status: 'failed',
      stoppedIn: { phase: 'running' },
      error: { code: 'rate_limited', retryable: true },
    });
    expect(b.shown[0]?.message).toContain('resume');
  });

  it('stays quiet for Runs still working, cancelled by the user, or saved again', async () => {
    const { shown, store } = setup(false);
    await store.saveRun({ ...base, status: 'running' });
    await store.saveRun({ ...base, status: 'cancelled' });
    await store.saveRun(done);
    await store.saveRun(done);
    expect(shown).toHaveLength(1);
  });

  it('tracks the panel through its connection', () => {
    const presence = createPanelPresence();
    let disconnect = () => {};
    presence.connected({
      name: PANEL_PORT_NAME,
      onDisconnect: { addListener: (cb) => (disconnect = cb) },
    });
    expect(presence.isOpen()).toBe(true);
    disconnect();
    expect(presence.isOpen()).toBe(false);
  });
});
