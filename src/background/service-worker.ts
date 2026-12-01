import { parseCommand } from '../shared/commands';
import {
  DEFAULT_MOCK_SCENARIO,
  isMockScenario,
  MOCK_SCENARIO_KEY,
  type MockScenario,
} from '../shared/settings';
import { createRunEngine } from './engine';
import { handleCommand } from './handleCommand';
import { createMockAgent } from './mock/mockAgent';
import { createMockWeb } from './mock/mockWeb';
import { createStorageStore } from './store';
import { systemClock } from './systemClock';

// The Mock scenario chosen in the settings; the Happy path until one is chosen.
async function chosenMockScenario(): Promise<MockScenario> {
  const stored = (await chrome.storage.local.get(MOCK_SCENARIO_KEY))[MOCK_SCENARIO_KEY];
  return isMockScenario(stored) ? stored : DEFAULT_MOCK_SCENARIO;
}

// Mock mode is the only mode until own-key mode arrives (tickets 13–15).
const engine = createRunEngine({
  agent: createMockAgent(systemClock, chosenMockScenario),
  web: createMockWeb(systemClock),
  store: createStorageStore(chrome.storage.local),
  clock: systemClock,
  network: { isOnline: () => navigator.onLine },
});

// Open the side panel when the toolbar button is clicked.
chrome.runtime.onInstalled.addListener(() => {
  chrome.sidePanel
    .setPanelBehavior({ openPanelOnActionClick: true })
    .catch((error: unknown) => console.error('Could not set side panel behaviour', error));
});

// Listeners must be registered synchronously at the top level so Chrome
// delivers messages that wake a stopped service worker.
chrome.runtime.onMessage.addListener((message: unknown) => {
  const command = parseCommand(message);
  if (!command) return;
  handleCommand(command, engine).catch((error: unknown) =>
    console.error('Command failed', command, error),
  );
  // No sendResponse: commands are one-way.
});
