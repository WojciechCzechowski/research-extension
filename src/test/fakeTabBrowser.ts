import type { Page } from '../shared/run';
import type { Clock } from '../background/interfaces';
import type { TabFallbackBrowser } from '../background/web/tabFallback';

// Fakes for the browser the tab fallback drives (SPEC.md, "Seam 1").

const LONG = 'Rendered by JavaScript. '.repeat(40);
export const renderedPage: Page = { title: 'Rendered', text: LONG };

// A browser with tabs, one tab group and an injected script, all faked.
export function fakeTabBrowser(options: { finalUrl?: (url: string) => string; script?: () => unknown } = {}) {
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
        return [{ result: options.script ? await options.script() : renderedPage }];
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

// The tab's timer expires only when the test calls `expire`.
export function timeoutClock() {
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

