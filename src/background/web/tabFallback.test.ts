import { describe, expect, it } from 'vitest';
import { TIMEOUTS } from '../../shared/limits';
import type { Run } from '../../shared/run';
import { fakeTabBrowser as fakeBrowser, renderedPage as page, timeoutClock as manualClock } from '../../test/fakeTabBrowser';
import { WebFailure, type Store } from '../interfaces';
import { withTabCleanup } from './tabCleanup';
import { createTabFallback, GROUP_TITLE } from './tabFallback';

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

  it('finds no text when the script gives back something that is not a page', async () => {
    const fake = fakeBrowser({ script: () => 'not a page' });
    const fallback = createTabFallback(fake.browser, manualClock().clock, noExclusions);
    expect(await fallback.render('https://example.org/')).toBeUndefined();
    expect(fake.tabs.size).toBe(0);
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

describe('Tab fallback reading HTML', () => {
  const resultsHtml = '<html><body><div class="result">A result</div></body></html>';

  it('returns the rendered HTML of a page opened inactive in the "Research" group, and closes the tab', async () => {
    const fake = fakeBrowser({ script: () => resultsHtml });
    let groupDuringScript: { title?: string; collapsed?: boolean } | undefined;
    const execute = fake.browser.scripting.executeScript;
    fake.browser.scripting.executeScript = async (injection) => {
      groupDuringScript = [...fake.groups.values()][0];
      return execute(injection);
    };
    const fallback = createTabFallback(fake.browser, manualClock().clock, noExclusions);

    expect(await fallback.renderHtml('https://html.duckduckgo.com/html/?q=tides')).toBe(resultsHtml);
    expect(fake.created).toEqual([{ url: 'https://html.duckduckgo.com/html/?q=tides', active: false }]);
    expect(groupDuringScript).toEqual({ title: GROUP_TITLE, collapsed: true });
    expect(fake.tabs.size).toBe(0);
  });

  it('reads the whole document from the live DOM', async () => {
    const fake = fakeBrowser();
    let read: unknown;
    fake.browser.scripting.executeScript = async (injection) => {
      document.documentElement.innerHTML = '<head><title>Live</title></head><body><p>rendered</p></body>';
      read = await injection.func(...(injection.args ?? []));
      return [{ result: read }];
    };
    const fallback = createTabFallback(fake.browser, manualClock().clock, noExclusions);
    const html = await fallback.renderHtml('https://example.org/');
    expect(html).toBe(read);
    expect(html).toMatch(/^<html[^>]*><head><title>Live<\/title><\/head><body><p>rendered<\/p><\/body><\/html>$/);
  });

  it('fails with page_blocked when the script gives back no HTML', async () => {
    const fake = fakeBrowser({ script: () => undefined });
    const fallback = createTabFallback(fake.browser, manualClock().clock, noExclusions);
    await expect(fallback.renderHtml('https://example.org/')).rejects.toMatchObject({ code: 'page_blocked' });
    expect(fake.tabs.size).toBe(0);
  });

  it('never opens an Excluded domain', async () => {
    const fake = fakeBrowser({ script: () => resultsHtml });
    const fallback = createTabFallback(fake.browser, manualClock().clock, async () => ['duckduckgo.com']);
    await expect(fallback.renderHtml('https://html.duckduckgo.com/html/?q=x')).rejects.toMatchObject({
      code: 'page_blocked',
    });
    expect(fake.created).toEqual([]);
  });

  it('fails with page_timeout after the tab timeout, and closes the tab', async () => {
    const fake = fakeBrowser({ script: () => new Promise(() => undefined) });
    const { clock, expire } = manualClock();
    const fallback = createTabFallback(fake.browser, clock, noExclusions);
    const result = fallback.renderHtml('https://example.org/slow').catch((e: unknown) => e);
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(fake.tabs.size).toBe(1);
    expire();
    expect(await result).toMatchObject({ code: 'page_timeout' });
    expect(fake.tabs.size).toBe(0);
    expect(fake.listeners.size).toBe(0);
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
