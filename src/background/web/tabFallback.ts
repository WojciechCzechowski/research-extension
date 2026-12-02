import { MIN_PAGE_CHARS, TIMEOUTS } from '../../shared/limits';
import type { Page } from '../../shared/run';
import { isExcludedUrl } from '../../shared/settings';
import { WebFailure, type Clock } from '../interfaces';
import type { TabRenderer } from './realWeb';

export const GROUP_TITLE = 'Research';
export const GROUP_STORAGE_KEY = 'researchTabGroup';
const MAX_LIVE_CHARS = 100_000;
const RENDER_WAIT_MS = 4_000;

type Tab = { id?: number; url?: string; pendingUrl?: string; status?: string };

// The parts of the browser the fallback uses, so tests can fake them (Seam 1).
export interface TabFallbackBrowser {
  tabs: {
    create(properties: { url: string; active: boolean }): Promise<Tab>;
    get(tabId: number): Promise<Tab>;
    group(options: { tabIds: number[]; groupId?: number }): Promise<number>;
    query(info: { groupId: number }): Promise<Tab[]>;
    remove(tabIds: number | number[]): Promise<void>;
    onUpdated: {
      addListener(listener: (tabId: number, change: { status?: string }) => void): void;
      removeListener(listener: (tabId: number, change: { status?: string }) => void): void;
    };
  };
  tabGroups: {
    update(groupId: number, properties: { title: string; collapsed: boolean }): Promise<unknown>;
  };
  scripting: {
    executeScript(injection: {
      target: { tabId: number };
      func: (minChars: number, maxChars: number, waitMs: number) => Promise<Page | undefined>;
      args: [number, number, number];
    }): Promise<Array<{ result?: Page | undefined }>>;
  };
  // Where the group's id is kept, so the group can be found again after the
  // service worker restarts (chrome.storage.session).
  storage: {
    get(key: string): Promise<Record<string, unknown>>;
    set(items: Record<string, unknown>): Promise<void>;
    remove(key: string): Promise<void>;
  };
}

// Runs inside the page, injected as one function (no content script). It
// waits a little for the page to render, then reads the live DOM's text.
// Self-contained: only its arguments cross into the page.
async function readLiveDom(minChars: number, maxChars: number, waitMs: number): Promise<Page | undefined> {
  const read = () => {
    const clean = (text: string) =>
      text
        .replace(/[ \t]+/g, ' ')
        .replace(/\s*\n\s*/g, '\n')
        .trim();
    const main = document.querySelector<HTMLElement>('article, main, [role="main"]');
    const fromMain = clean(main?.innerText ?? '');
    return fromMain.length >= minChars ? fromMain : clean(document.body?.innerText ?? '');
  };
  const deadline = Date.now() + waitMs;
  let text = read();
  while (text.length < minChars && Date.now() < deadline) {
    await new Promise((resolve) => setTimeout(resolve, 250));
    text = read();
  }
  if (!text) return undefined;
  return { title: document.title.trim() || location.hostname, text: text.slice(0, maxChars) };
}

// Renders pages in inactive tabs inside one collapsed "Research" tab group, so
// the agent's browsing is visible but apart from the user's own tabs (ADR 0002).
export function createTabFallback(
  browser: TabFallbackBrowser,
  clock: Clock,
  excludedDomains: () => Promise<readonly string[]>,
): TabRenderer & { removeGroup(): Promise<void> } {
  async function openInGroup(tabId: number): Promise<void> {
    const saved = (await browser.storage.get(GROUP_STORAGE_KEY))[GROUP_STORAGE_KEY];
    if (typeof saved === 'number') {
      // The group is gone once its last tab closed: then a new one is made.
      const joined = await browser.tabs.group({ tabIds: [tabId], groupId: saved }).then(
        () => true,
        () => false,
      );
      if (joined) return;
    }
    const groupId = await browser.tabs.group({ tabIds: [tabId] });
    await browser.tabGroups.update(groupId, { title: GROUP_TITLE, collapsed: true });
    await browser.storage.set({ [GROUP_STORAGE_KEY]: groupId });
  }

  function loaded(tabId: number): { done: Promise<Tab>; stop(): void } {
    let listener: ((id: number, change: { status?: string }) => void) | undefined;
    const done = new Promise<Tab>((resolve, reject) => {
      const check = () => browser.tabs.get(tabId).then((tab) => tab.status === 'complete' && resolve(tab), reject);
      listener = (id, change) => {
        if (id === tabId && change.status === 'complete') void check();
      };
      browser.tabs.onUpdated.addListener(listener);
      void check();
    });
    return { done, stop: () => listener && browser.tabs.onUpdated.removeListener(listener) };
  }

  async function renderIn(tabId: number): Promise<Page | undefined> {
    const load = loaded(tabId);
    try {
      const tab = await load.done;
      // A redirect may have led to an Excluded domain, where the user is logged in.
      if (!tab.url || isExcludedUrl(tab.url, await excludedDomains())) throw new WebFailure('page_blocked');
      const [injection] = await browser.scripting.executeScript({
        target: { tabId },
        func: readLiveDom,
        args: [MIN_PAGE_CHARS, MAX_LIVE_CHARS, RENDER_WAIT_MS],
      });
      return injection?.result;
    } catch (error) {
      if (error instanceof WebFailure) throw error;
      // The browser would not run a script there (an error page, a PDF viewer).
      throw new WebFailure('page_blocked');
    } finally {
      load.stop();
    }
  }

  return {
    async render(url) {
      if (!/^https?:\/\//i.test(url) || isExcludedUrl(url, await excludedDomains())) {
        throw new WebFailure('page_blocked');
      }
      const tab = await browser.tabs.create({ url, active: false });
      const tabId = tab.id;
      if (tabId === undefined) throw new WebFailure('page_blocked');
      const timer = clock.startTimer(TIMEOUTS.tabMs);
      try {
        const work = openInGroup(tabId).then(() => renderIn(tabId));
        const page = await Promise.race([work, timer.expired.then(() => 'timeout' as const)]);
        if (page === 'timeout') {
          void work.catch(() => undefined);
          throw new WebFailure('page_timeout');
        }
        return page;
      } finally {
        timer.cancel();
        await browser.tabs.remove(tabId).catch(() => undefined);
      }
    },

    // Whatever the Run's final status, nothing of the group stays behind.
    async removeGroup() {
      const saved = (await browser.storage.get(GROUP_STORAGE_KEY))[GROUP_STORAGE_KEY];
      if (typeof saved !== 'number') return;
      await browser.storage.remove(GROUP_STORAGE_KEY);
      const tabs = await browser.tabs.query({ groupId: saved }).catch(() => [] as Tab[]);
      const ids = tabs.flatMap((tab) => (tab.id === undefined ? [] : [tab.id]));
      if (ids.length > 0) await browser.tabs.remove(ids).catch(() => undefined);
    },
  };
}
