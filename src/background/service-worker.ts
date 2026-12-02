import { loadApiKey, reportKeyProblem } from '../shared/apiKey';
import { parseCommand } from '../shared/commands';
import {
  LIMITS_KEY,
  limitsOf,
  MOCK_SCENARIO_KEY,
  MODE_KEY,
  MODEL_KEY,
  EXCLUDED_DOMAINS_KEY,
  excludedDomainsOf,
  mockScenarioOf,
  modelOf,
  modeOf,
  type MockScenario,
} from '../shared/settings';
import { createByokAgent } from './byok/byokAgent';
import { createRunEngine } from './engine';
import { handleCommand } from './handleCommand';
import { createPanelPresence, withFinishNotification } from './finishNotification';
import { createPanelOpener } from './panelOpener';
import { createKeepAlive, KEEP_ALIVE_ALARM } from './keepAlive';
import { createMockAgent } from './mock/mockAgent';
import { createMockWeb } from './mock/mockWeb';
import { createModeAgent } from './modeAgent';
import { recoverOnStart } from './recovery';
import { createStorageStore } from './store';
import { systemClock } from './systemClock';
import { offscreenParser } from './web/offscreenParser';
import { withTabCleanup } from './web/tabCleanup';
import { createTabFallback } from './web/tabFallback';
import { createRealWeb } from './web/realWeb';
import type { Web } from './interfaces';
import type { RunAgent } from '../shared/run';

// The Mock scenario chosen in the settings; the Happy path until one is chosen.
async function chosenMockScenario(): Promise<MockScenario> {
  return mockScenarioOf((await chrome.storage.local.get(MOCK_SCENARIO_KEY))[MOCK_SCENARIO_KEY]);
}

// The limits chosen in the settings, read each time research begins or continues.
async function chosenLimits() {
  return limitsOf((await chrome.storage.local.get(LIMITS_KEY))[LIMITS_KEY]);
}

// The Agent a new Run is started with, recorded on it (ADR 0013).
async function chosenAgent(): Promise<RunAgent> {
  const stored = await chrome.storage.local.get([MODE_KEY, MODEL_KEY, MOCK_SCENARIO_KEY]);
  return modeOf(stored[MODE_KEY]) === 'ownKey'
    ? { mode: 'byok', model: modelOf(stored[MODEL_KEY]) }
    : { mode: 'mock', scenario: mockScenarioOf(stored[MOCK_SCENARIO_KEY]) };
}

// The real web in own-key mode, the fake one otherwise; chosen at each call.
const mockWeb = createMockWeb(systemClock);
// Searches, and pages the fetch could not read, are rendered in a tab, never on
// an Excluded domain (tickets 16 and 32).
const tabFallback = createTabFallback(
  {
    tabs: chrome.tabs,
    tabGroups: chrome.tabGroups,
    scripting: chrome.scripting,
    storage: chrome.storage.session,
  },
  systemClock,
  async () => excludedDomainsOf((await chrome.storage.local.get(EXCLUDED_DOMAINS_KEY))[EXCLUDED_DOMAINS_KEY]),
);
const realWeb = createRealWeb(offscreenParser, tabFallback);
async function chosenWeb(): Promise<Web> {
  return modeOf((await chrome.storage.local.get(MODE_KEY))[MODE_KEY]) === 'ownKey' ? realWeb : mockWeb;
}
const web: Web = {
  search: async (query) => (await chosenWeb()).search(query),
  readPage: async (url) => (await chosenWeb()).readPage(url),
};

// The side panel, or a tab where the browser has none (Opera Neon, ticket 26).
const panelUrl = chrome.runtime.getURL('src/sidepanel/index.html');
const panelOpener = createPanelOpener(chrome, panelUrl);
const panel = createPanelPresence(chrome.runtime, panelUrl);

// A Run that ends while the panel is closed shows a notification; clicking it
// opens the panel (ticket 19).
const store = withFinishNotification(
  withTabCleanup(createStorageStore(chrome.storage.local), tabFallback.removeGroup),
  {
    show: ({ id, title, message }) =>
      void chrome.notifications
        .create(id, {
          type: 'basic',
          iconUrl: chrome.runtime.getURL('icon-128.png'),
          title,
          message,
        })
        .catch((error: unknown) => console.error('Could not show the notification', error)),
  },
  panel,
);
// The window to open the panel in is tracked ahead of time, so the click can
// open it at once and keep the user gesture.
let focusedWindowId: number | undefined;
chrome.windows.onFocusChanged.addListener((windowId) => {
  if (windowId !== chrome.windows.WINDOW_ID_NONE) focusedWindowId = windowId;
});
chrome.notifications.onClicked.addListener((id) => {
  void chrome.notifications.clear(id);
  const open = (windowId: number) => panelOpener.open(windowId);
  (focusedWindowId !== undefined
    ? open(focusedWindowId)
    : chrome.windows
        .getLastFocused({ windowTypes: ['normal'] })
        .then((window) => (window.id === undefined ? undefined : open(window.id)))
  )?.catch((error: unknown) => console.error('Could not open the panel', error));
});

// The Agent of the chosen mode: scripted in Mock mode, the model with an own key.
const agent = createModeAgent(
  {
    mock: createMockAgent(systemClock, chosenMockScenario),
    ownKey: createByokAgent({
      settings: async () => ({
        apiKey: await loadApiKey(),
        model: modelOf((await chrome.storage.local.get(MODEL_KEY))[MODEL_KEY]),
      }),
      reportKeyProblem,
    }),
  },
  async () => modeOf((await chrome.storage.local.get(MODE_KEY))[MODE_KEY]),
);

const engine = createRunEngine({
  agent,
  web,
  store,
  clock: systemClock,
  network: { isOnline: () => navigator.onLine },
  limits: chosenLimits,
  chosenAgent,
});

// Open the panel when the toolbar button is clicked.
panelOpener.listenToToolbarButton((error) => console.error('Could not open the panel', error));

const logError = (what: string) => (error: unknown) => console.error(what, error);

// The alarm is kept while this engine is working on a Run (it may not be
// saved yet) or a Run is active in storage.
const keepAlive = createKeepAlive(
  chrome.alarms,
  async () => engine.isWorking() || (await store.getActiveRun()) !== undefined,
);

// Each time the service worker starts: interrupt the active Run after a
// browser restart, or carry on with it (ADR 0006). Commands and alarms wait
// for this, so they never act on a Run that is about to be interrupted.
const recovered = recoverOnStart(engine, chrome.storage.session)
  .catch(logError('Could not recover the active Run'))
  .then(keepAlive.update);

// Listeners must be registered synchronously at the top level so Chrome
// delivers messages and alarms that wake a stopped service worker.
chrome.runtime.onMessage.addListener((message: unknown) => {
  const command = parseCommand(message);
  if (!command) return;
  void recovered.then(async () => {
    const handled = handleCommand(command, engine).catch((error: unknown) =>
      console.error('Command failed', command, error),
    );
    // Asked once the engine has taken the command, so a Run it is starting counts.
    void keepAlive.update();
    await handled;
    await keepAlive.update();
  });
  // No sendResponse: commands are one-way.
});

// Waking up is enough to continue a Run the browser stopped; if this service
// worker is already working on it, nothing more happens.
chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name !== KEEP_ALIVE_ALARM) return;
  void recovered.then(async () => {
    const continued = engine.continueActiveRun().catch(logError('Could not continue the Run'));
    void keepAlive.update();
    await continued;
    await keepAlive.update();
  });
});
