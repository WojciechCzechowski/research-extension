// Opens the panel. Where the browser has chrome.sidePanel, that is the side
// panel. Where it does not (Opera Neon ships the API switched off), the same
// page opens in a tab instead, so the extension still works there (ticket 26).

type Context = { tabId: number; windowId: number };

export interface PanelBrowser {
  // Undefined in a browser without the side panel API.
  sidePanel?: {
    setPanelBehavior(behavior: { openPanelOnActionClick: boolean }): Promise<void>;
    open(options: { windowId: number }): Promise<void>;
  };
  action: { onClicked: { addListener(listener: (tab: { windowId: number }) => void): void } };
  runtime: {
    getContexts(filter: { contextTypes: Array<'TAB'>; documentUrls: string[] }): Promise<Context[]>;
  };
  tabs: {
    create(properties: { url: string; windowId: number }): Promise<unknown>;
    update(tabId: number, properties: { active: boolean }): Promise<unknown>;
  };
  windows: { update(windowId: number, properties: { focused: boolean }): Promise<unknown> };
}

export interface PanelOpener {
  // Whether the panel is a side panel here, or a tab.
  readonly kind: 'sidePanel' | 'tab';
  // Makes the toolbar button (and its shortcut) open the panel. Call it at the
  // top level of the service worker, so the click listener is registered in time.
  listenToToolbarButton(onError: (error: unknown) => void): void;
  // Opens the panel in the given window. With a side panel this must run
  // within a user gesture; a tab that already shows the panel is brought forward.
  open(windowId: number): Promise<void>;
}

export function createPanelOpener(browser: PanelBrowser, panelUrl: string): PanelOpener {
  const { sidePanel } = browser;
  if (sidePanel) {
    return {
      kind: 'sidePanel',
      listenToToolbarButton: (onError) =>
        void sidePanel.setPanelBehavior({ openPanelOnActionClick: true }).catch(onError),
      open: (windowId) => sidePanel.open({ windowId }),
    };
  }

  const openTab = async (windowId: number) => {
    // One panel tab is enough: one Run is active at a time.
    const [existing] = await browser.runtime.getContexts({
      contextTypes: ['TAB'],
      documentUrls: [panelUrl],
    });
    if (existing) {
      await browser.tabs.update(existing.tabId, { active: true });
      await browser.windows.update(existing.windowId, { focused: true });
      return;
    }
    await browser.tabs.create({ url: panelUrl, windowId });
  };
  return {
    kind: 'tab',
    listenToToolbarButton: (onError) =>
      browser.action.onClicked.addListener((tab) => void openTab(tab.windowId).catch(onError)),
    open: openTab,
  };
}
