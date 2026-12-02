import { describe, expect, it } from 'vitest';
import { TIMEOUTS } from '../../shared/limits';
import type { Page, Run } from '../../shared/run';
import { WebFailure, type Clock, type Store } from '../interfaces';
import { withTabCleanup } from './tabCleanup';
import { createTabFallback, GROUP_TITLE, type TabFallbackBrowser } from './tabFallback';

const LONG = 'Rendered by JavaScript. '.repeat(40);
const page: Page = { title: 'Rendered', text: LONG };

// A browser with tabs, one tab group and an injected script, all faked.
function fakeBrowser(options: { finalUrl?: (url: string) => string; script?: () => Page | undefined | Promise<Page | undefined> } = {}) {
  let nextId = 1;
  const tabs = new Map<number, { id: number; url: string; status: string; groupId?: number }>();
  const groups = new Map<number, { title?: string; collapsed?: boolean }>();
  const listeners = new Set<(tabId: number, change: { status?: string; url?: string }) => void>();
  const session = new Map<string, unknown>();
  const log: string[] = [];
  const created: Array<{ url: string; active: boolean }> = [];
  const browser: TabFallbackBrowser = {
    tabs: {
      async create(properties) {
        created.push(properties);
        const id = nextId++;
        tabs.set(id, { id, url: options.finalUrl?.(properties.url) ?? properties.url, status: 'loading' });
        setTimeout(() => {
          const tab = tabs.get(id);
          if (!tab) return;
          tab.status = 'complete';
          listeners.forEach((listener) => listener(id, { status: 'complete' }));
        }, 0);
        return { id };
      },
      async get(id) {
        const tab = tabs.get(id);
        if (!tab) throw new Error('No tab');
        return { ...tab };
      },
      async group({ tabIds, groupId }) {
        if (groupId !== undefined && !groups.has(groupId)) throw new Error('No group');
        const id = groupId ?? 100 + groups.size + nextId++;
        if (groupId === undefined) groups.set(id, {});
        for (const tabId of tabIds) tabs.get(tabId)!.groupId = id;
        return id;
      },
      async query({ groupId }) {
        return [...tabs.values()].filter((tab) => tab.groupId === groupId);
      },
      async remove(ids) {
        for (const id of [ids].flat()) {
          const tab = tabs.get(id);
          tabs.delete(id);
          log.push(`removed ${id}`);
          // A group disappears with its last tab.
          if (tab?.groupId !== undefined && ![...tabs.values()].some((t) => t.groupId === tab.groupId)) {
            groups.delete(tab.groupId);
          }
        }
      },
      onUpdated: {
        addListener: (listener) => void listeners.add(listener),
        removeListener: (listener) => void listeners.delete(listener),
      },
    },
    tabGroups: {
      async update(groupId, properties) {
        Object.assign(groups.get(groupId)!, properties);
      },
      async query({ title }) {
        return [...groups].filter(([, g]) => g.title === title).map(([id]) => ({ id }));
      },
    },
    scripting: {
      async executeScript() {
        return [{ result: options.script ? await options.script() : page }];
      },
    },
    storage: {
      async get(key) {
        return session.has(key) ? { [key]: session.get(key) } : {};
      },
      async set(items) {
        Object.entries(items).forEach(([key, value]) => session.set(key, value));
      },
      async remove(key) {
        session.delete(key);
      },
    },
  };
  return { browser, tabs, groups, created, log, listeners };
}

function manualClock() {
  let fire: (() => void) | undefined;
  const clock: Clock = {
    now: () => 0,
    sleep: async () => undefined,
    startTimer: (ms) => {
      const expired = new Promise<void>((resolve) => (fire = resolve));
      void ms;
      return { expired, cancel: () => (fire = undefined) };
    },
  };
  return { clock, expire: () => fire?.() };
}

const noExclusions = async () => [] as string[];

describe('Tab fallback', () => {
  it('opens the page inactive in a collapsed "Research" group and returns the rendered text', async () => {
    const fake = fakeBrowser();
    let groupDuringScript: { title?: string; collapsed?: boolean } | undefined;
    fake.browser.scripting.executeScript = async () => {
      groupDuringScript = [...fake.groups.values()][0];
      return [{ result: page }];
    };
    const fallback = createTabFallback(fake.browser, manualClock().clock, noExclusions);

    expect(await fallback.render('https://example.org/app')).toEqual(page);
    expect(fake.created).toEqual([{ url: 'https://example.org/app', active: false }]);
    expect(groupDuringScript).toEqual({ title: GROUP_TITLE, collapsed: true });
    expect(fake.tabs.size).toBe(0);
  });

  it('keeps one group for several pages, making a new one when it is gone', async () => {
    const fake = fakeBrowser();
    const fallback = createTabFallback(fake.browser, manualClock().clock, noExclusions);
    await fallback.render('https://example.org/a');
    await fallback.render('https://example.org/b');
    expect(fake.groups.size).toBe(0); // emptied with the last tab
    expect(fake.created).toHaveLength(2);
  });

  it('never opens an Excluded domain or its subdomains, nor anything but http(s)', async () => {
    const fake = fakeBrowser();
    const fallback = createTabFallback(fake.browser, manualClock().clock, async () => ['bank.com']);
    for (const url of ['https://bank.com/x', 'https://login.bank.com/', 'file:///etc/passwd', 'not a url']) {
      await expect(fallback.render(url)).rejects.toMatchObject({ code: 'page_blocked' });
    }
    expect(fake.created).toEqual([]);
  });

  it('refuses, and closes the tab, when the page redirects to an Excluded domain', async () => {
    const fake = fakeBrowser({ finalUrl: () => 'https://mail.google.com/inbox' });
    let ran = false;
    fake.browser.scripting.executeScript = async () => ((ran = true), [{ result: page }]);
    const fallback = createTabFallback(fake.browser, manualClock().clock, async () => ['mail.google.com']);
    await expect(fallback.render('https://short.link/x')).rejects.toMatchObject({ code: 'page_blocked' });
    expect(ran).toBe(false);
    expect(fake.tabs.size).toBe(0);
  });

  it('fails with page_timeout after the tab timeout, and closes the tab', async () => {
    const fake = fakeBrowser({ script: () => new Promise(() => undefined) });
    const { clock, expire } = manualClock();
    const fallback = createTabFallback(fake.browser, clock, noExclusions);
    const result = fallback.render('https://example.org/slow').catch((e: unknown) => e);
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(fake.tabs.size).toBe(1);
    expire();
    expect(await result).toMatchObject({ code: 'page_timeout' });
    expect(fake.tabs.size).toBe(0);
  });

  it('closes a tab as soon as it navigates to an Excluded domain, before it finishes loading', async () => {
    const fake = fakeBrowser();
    const get = fake.browser.tabs.get;
    let announced = false;
    fake.browser.tabs.get = async (id) => {
      const tab = await get(id);
      if (!announced) {
        announced = true;
        // A redirect, announced before the load completes.
        fake.listeners.forEach((l) => l(id, { url: 'https://mail.google.com/inbox' }));
      }
      return { ...tab, status: 'loading' };
    };
    let ran = false;
    fake.browser.scripting.executeScript = async () => ((ran = true), [{ result: page }]);
    const fallback = createTabFallback(fake.browser, manualClock().clock, async () => ['mail.google.com']);
    await expect(fallback.render('https://short.link/x')).rejects.toMatchObject({ code: 'page_blocked' });
    expect(ran).toBe(false);
    expect(fake.tabs.size).toBe(0);
  });

  it('stops listening to tab updates once a render ends, even after a timeout', async () => {
    const fake = fakeBrowser({ script: () => new Promise(() => undefined) });
    const { clock, expire } = manualClock();
    const fallback = createTabFallback(fake.browser, clock, noExclusions);
    const result = fallback.render('https://example.org/slow').catch(() => undefined);
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(fake.listeners.size).toBe(1);
    expire();
    await result;
    expect(fake.listeners.size).toBe(0);
  });

  it('finds the group by its title when the stored id was lost in a restart', async () => {
    const fake = fakeBrowser({ script: () => new Promise(() => undefined) });
    const fallback = createTabFallback(fake.browser, manualClock().clock, noExclusions);
    void fallback.render('https://example.org/stuck').catch(() => undefined);
    await new Promise((resolve) => setTimeout(resolve, 10));
    await fake.browser.storage.remove('researchTabGroup');
    await fallback.removeGroup();
    expect(fake.tabs.size).toBe(0);
  });

  it('uses the 15s tab timeout', () => {
    expect(TIMEOUTS.tabMs).toBe(15_000);
  });

  it('fails with page_blocked when the browser refuses to run the script', async () => {
    const fake = fakeBrowser({ script: () => Promise.reject(new Error('Cannot access')) });
    const fallback = createTabFallback(fake.browser, manualClock().clock, noExclusions);
    await expect(fallback.render('https://example.org/')).rejects.toBeInstanceOf(WebFailure);
  });

  it('removes any tab left in the group, and forgets it, when asked', async () => {
    const fake = fakeBrowser({ script: () => new Promise(() => undefined) });
    const fallback = createTabFallback(fake.browser, manualClock().clock, noExclusions);
    void fallback.render('https://example.org/stuck').catch(() => undefined);
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(fake.tabs.size).toBe(1);
    await fallback.removeGroup();
    expect(fake.tabs.size).toBe(0);
    await fallback.removeGroup(); // nothing left: no problem
  });
});

describe('Tab cleanup', () => {
  const run = (status: string) => ({ id: 'r', status }) as unknown as Run;
  it.each(['running', 'writing', 'paused'])('keeps the group while the Run is %s', async (status) => {
    let removed = 0;
    const store = { saveRun: async () => undefined } as unknown as Store;
    await withTabCleanup(store, async () => void removed++).saveRun(run(status));
    expect(removed).toBe(0);
  });

  it.each(['done', 'failed', 'cancelled', 'interrupted'])('removes the group when the Run is %s', async (status) => {
    let removed = 0;
    const store = { saveRun: async () => undefined } as unknown as Store;
    await withTabCleanup(store, async () => void removed++).saveRun(run(status));
    expect(removed).toBe(1);
  });

  it('still saves when the group cannot be removed', async () => {
    const saved: string[] = [];
    const store = { saveRun: async (r: Run) => void saved.push(r.status) } as unknown as Store;
    await withTabCleanup(store, () => Promise.reject(new Error('x'))).saveRun(run('done'));
    expect(saved).toEqual(['done']);
  });
});
