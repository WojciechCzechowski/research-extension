import { describe, expect, it } from 'vitest';
import { createPanelOpener, type PanelBrowser } from './panelOpener';

const PANEL_URL = 'chrome-extension://id/src/sidepanel/index.html';

function fakeBrowser(options: { sidePanel: boolean; panelTab?: { tabId: number; windowId: number } }) {
  const calls: string[] = [];
  let clickListener: ((tab: { windowId: number }) => void) | undefined;
  const browser: PanelBrowser = {
    sidePanel: options.sidePanel
      ? {
          setPanelBehavior: async (b) => void calls.push(`setPanelBehavior ${b.openPanelOnActionClick}`),
          open: async ({ windowId }) => void calls.push(`sidePanel.open ${windowId}`),
        }
      : undefined,
    action: { onClicked: { addListener: (listener) => void (clickListener = listener) } },
    runtime: {
      getContexts: async (filter) => {
        expect(filter).toEqual({ contextTypes: ['TAB'], documentUrls: [PANEL_URL] });
        return options.panelTab ? [options.panelTab] : [];
      },
    },
    tabs: {
      create: async ({ url, windowId }) => void calls.push(`tabs.create ${url} ${windowId}`),
      update: async (tabId, { active }) => void calls.push(`tabs.update ${tabId} ${active}`),
    },
    windows: {
      update: async (windowId, { focused }) => void calls.push(`windows.update ${windowId} ${focused}`),
    },
  };
  return { browser, calls, click: (windowId: number) => clickListener?.({ windowId }) };
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

describe('Panel opener', () => {
  it('uses the side panel where the browser has one', async () => {
    const { browser, calls, click } = fakeBrowser({ sidePanel: true });
    const opener = createPanelOpener(browser, PANEL_URL);
    opener.listenToToolbarButton(() => {});
    await opener.open(7);
    click(7);
    await settle();
    expect(opener.kind).toBe('sidePanel');
    // The browser opens the side panel itself on a click, so no click listener acts.
    expect(calls).toEqual(['setPanelBehavior true', 'sidePanel.open 7']);
  });

  it('opens the panel page in a tab where the browser has no side panel', async () => {
    const { browser, calls, click } = fakeBrowser({ sidePanel: false });
    const opener = createPanelOpener(browser, PANEL_URL);
    opener.listenToToolbarButton(() => {});
    click(3);
    await settle();
    expect(opener.kind).toBe('tab');
    expect(calls).toEqual([`tabs.create ${PANEL_URL} 3`]);
  });

  it('brings forward the tab that already shows the panel instead of opening another', async () => {
    const { browser, calls } = fakeBrowser({ sidePanel: false, panelTab: { tabId: 12, windowId: 4 } });
    await createPanelOpener(browser, PANEL_URL).open(3);
    expect(calls).toEqual(['tabs.update 12 true', 'windows.update 4 true']);
  });

  it('reports a failed click instead of throwing', async () => {
    const { browser, click } = fakeBrowser({ sidePanel: false });
    browser.tabs.create = async () => {
      throw new Error('no window');
    };
    const errors: unknown[] = [];
    createPanelOpener(browser, PANEL_URL).listenToToolbarButton((e) => errors.push(e));
    click(3);
    await settle();
    expect(errors).toHaveLength(1);
  });
});
