import { describe, expect, it } from 'vitest';
import { createPanelPresence, withFinishNotification, type Notifier } from './finishNotification';
import { RUN_SCHEMA_VERSION, type Run, type RunOf } from '../shared/run';
import type { Store } from './interfaces';
import { TEST_AGENT } from '../test/testAgent';

const base = {
  schemaVersion: RUN_SCHEMA_VERSION,
  agent: TEST_AGENT,
  id: 'r1',
  question: 'Why?',
  createdAt: 0,
  steps: [],
};
const done: RunOf<'done'> = { ...base, status: 'done', language: 'en', report: 'x' };

function setup(open: boolean) {
  const shown: Array<{ id: string; title: string; message: string }> = [];
  const saved: Run[] = [];
  const notifier: Notifier = { show: (n) => shown.push(n) };
  const store = {
    saveRun: async (r: Run) => void saved.push(r),
    getRun: async (id: string) => saved.findLast((r) => r.id === id),
  } as unknown as Store;
  return {
    shown,
    saved,
    store: withFinishNotification(store, notifier, { isOpen: async () => open }),
  };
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

  it('notifies again when a failed Run is resumed and ends again', async () => {
    const { shown, store } = setup(false);
    await store.saveRun({
      ...base,
      status: 'failed',
      stoppedIn: { phase: 'running' },
      error: { code: 'rate_limited', retryable: true },
    });
    await store.saveRun({ ...base, status: 'running' });
    await store.saveRun(done);
    expect(shown).toHaveLength(2);
  });

  it('asks the browser whether the panel page is open, in a side panel or a tab', async () => {
    let contexts: unknown[] = [{}];
    const filters: unknown[] = [];
    const presence = createPanelPresence(
      {
        getContexts: async (filter) => {
          filters.push(filter);
          return contexts;
        },
      },
      'chrome-extension://id/panel.html',
    );
    expect(await presence.isOpen()).toBe(true);
    expect(filters[0]).toEqual({
      contextTypes: ['SIDE_PANEL', 'TAB'],
      documentUrls: ['chrome-extension://id/panel.html'],
    });
    contexts = [];
    expect(await presence.isOpen()).toBe(false);
  });
});
