import { MIN_PAGE_CHARS, TIMEOUTS } from '../../shared/limits';
import type { Page } from '../../shared/run';
import { isExcludedUrl } from '../../shared/settings';
import { WebFailure, type Clock } from '../interfaces';
import type { TabRenderer } from './realWeb';

export const GROUP_TITLE = 'Research';
export const GROUP_STORAGE_KEY = 'researchTabGroup';
const MAX_LIVE_CHARS = 100_000;
const RENDER_WAIT_MS = 4_000;

type TabChange = { status?: string; url?: string };
type Tab = { id?: number; url?: string; pendingUrl?: string; status?: string };

// The parts of the browser the fallback uses, so tests can fake them (Seam 1).
export interface TabFallbackBrowser {
  tabs: {
    create(properties: { url: string; active: boolean }): Promise<Tab>;
    get(tabId: number): Promise<Tab>;
    group(options: { tabIds: [number, ...number[]]; groupId?: number }): Promise<number>;
    query(info: { groupId: number }): Promise<Tab[]>;
    remove(tabIds: number | number[]): Promise<void>;
    onUpdated: {
      addListener(listener: (tabId: number, change: TabChange) => void): void;
      removeListener(listener: (tabId: number, change: TabChange) => void): void;
    };
  };
  tabGroups: {
    update(groupId: number, properties: { title: string; collapsed: boolean }): Promise<unknown>;
    query(info: { title: string }): Promise<Array<{ id: number }>>;
  };
  scripting: {
    // Runs one self-contained function in the tab; its result crosses back unchecked.
    executeScript(injection: {
      target: { tabId: number };
      func: (...args: any[]) => unknown;
      args?: unknown[];
    }): Promise<Array<{ result?: unknown }>>;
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

const isPage = (value: unknown): value is Page =>
  typeof value === 'object' &&
  value !== null &&
  typeof (value as Page).title === 'string' &&
  typeof (value as Page).text === 'string';

// Runs inside the page: the live document's HTML, after its scripts have run.
function readLiveHtml(): string {
  return document.documentElement.outerHTML;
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

  // Settles when the tab finished loading. Fails as soon as it navigates to an
  // Excluded domain, so a redirect there is closed before it can finish loading.
  function loaded(tabId: number): { done: Promise<Tab>; stop(): void } {
    let listener: ((id: number, change: TabChange) => void) | undefined;
    const done = new Promise<Tab>((resolve, reject) => {
      const check = () =>
        browser.tabs.get(tabId).then((tab) => tab.status === 'complete' && resolve(tab), reject);
      listener = (id, change) => {
        if (id !== tabId) return;
        if (change.url !== undefined) {
          const url = change.url;
          void excludedDomains().then((domains) => {
            if (isExcludedUrl(url, domains)) reject(new WebFailure('page_blocked'));
          }, reject);
        }
        if (change.status === 'complete') void check();
      };
      browser.tabs.onUpdated.addListener(listener);
      void check();
    });
    return { done, stop: () => listener && browser.tabs.onUpdated.removeListener(listener) };
  }

  // Runs `read` once the tab has loaded. Fails with `page_blocked` when the tab
  // ended up on an Excluded domain or the browser would not run a script there.
  async function readIn<T>(
    tabId: number,
    load: { done: Promise<Tab> },
    read: (tabId: number) => Promise<T>,
  ): Promise<T> {
    try {
      const tab = await load.done;
      // A redirect may have led to an Excluded domain, where the user is logged in.
      if (!tab.url || isExcludedUrl(tab.url, await excludedDomains())) throw new WebFailure('page_blocked');
      return await read(tabId);
    } catch (error) {
      if (error instanceof WebFailure) throw error;
      // The browser would not run a script there (an error page, a PDF viewer).
      throw new WebFailure('page_blocked');
    }
  }

  // Runs one self-contained function in the tab. What comes back crossed from
  // the page, so the caller checks its shape.
  async function inject<Args extends unknown[]>(
    tabId: number,
    func: (...args: Args) => unknown,
    args: Args,
  ): Promise<unknown> {
    const [injection] = await browser.scripting.executeScript({ target: { tabId }, func, args });
    return injection?.result;
  }

  // Opens `url` in an inactive tab in the group, reads it with `read` once it
  // has loaded, and always closes the tab: on success, failure or timeout.
  async function inTab<T>(url: string, read: (tabId: number) => Promise<T>): Promise<T> {
    if (!/^https?:\/\//i.test(url) || isExcludedUrl(url, await excludedDomains())) {
      throw new WebFailure('page_blocked');
    }
    const tab = await browser.tabs.create({ url, active: false });
    const tabId = tab.id;
    if (tabId === undefined) throw new WebFailure('page_blocked');
    const timer = clock.startTimer(TIMEOUTS.tabMs);
    // Listening ends with this call, even when the timeout wins or the tab is closed.
    const load = loaded(tabId);
    load.done.catch(() => undefined);
    try {
      const work = openInGroup(tabId).then(() => readIn(tabId, load, read));
      const outcome = await Promise.race([
        work.then((value) => ({ value })),
        timer.expired.then(() => 'timeout' as const),
      ]);
      if (outcome === 'timeout') {
        void work.catch(() => undefined);
        throw new WebFailure('page_timeout');
      }
      return outcome.value;
    } finally {
      timer.cancel();
      load.stop();
      await browser.tabs.remove(tabId).catch(() => undefined);
    }
  }

  return {
    render: (url) =>
      inTab(url, async (tabId) => {
        const result = await inject(tabId, readLiveDom, [MIN_PAGE_CHARS, MAX_LIVE_CHARS, RENDER_WAIT_MS]);
        return isPage(result) ? result : undefined;
      }),

    renderHtml: (url) =>
      inTab(url, async (tabId) => {
        const result = await inject(tabId, readLiveHtml, []);
        if (typeof result !== 'string') throw new WebFailure('page_blocked');
        return result;
      }),

    // Whatever the Run's final status, nothing of the group stays behind.
    async removeGroup() {
      const saved = (await browser.storage.get(GROUP_STORAGE_KEY))[GROUP_STORAGE_KEY];
      await browser.storage.remove(GROUP_STORAGE_KEY);
      // The stored id is lost when the browser restarts, but the browser restores
      // the group with its title, so groups are also found by that.
      const byTitle = await browser.tabGroups.query({ title: GROUP_TITLE }).catch(() => []);
      const groupIds = new Set([...(typeof saved === 'number' ? [saved] : []), ...byTitle.map((g) => g.id)]);
      for (const groupId of groupIds) {
        const tabs = await browser.tabs.query({ groupId }).catch(() => [] as Tab[]);
        const ids = tabs.flatMap((tab) => (tab.id === undefined ? [] : [tab.id]));
        if (ids.length > 0) await browser.tabs.remove(ids).catch(() => undefined);
      }
    },
  };
}
