import { parseCommand } from '../shared/commands';
import { MOCK_SCENARIO_KEY, mockScenarioOf, type MockScenario } from '../shared/settings';
import { createRunEngine } from './engine';
import { handleCommand } from './handleCommand';
import { KEEP_ALIVE_ALARM, keepAliveWhileActive, startKeepAlive } from './keepAlive';
import { createMockAgent } from './mock/mockAgent';
import { createMockWeb } from './mock/mockWeb';
import { recoverOnStart } from './recovery';
import { createStorageStore } from './store';
import { systemClock } from './systemClock';

// The Mock scenario chosen in the settings; the Happy path until one is chosen.
async function chosenMockScenario(): Promise<MockScenario> {
  return mockScenarioOf((await chrome.storage.local.get(MOCK_SCENARIO_KEY))[MOCK_SCENARIO_KEY]);
}

const store = createStorageStore(chrome.storage.local);

// Mock mode is the only mode until own-key mode arrives (tickets 13–15).
const engine = createRunEngine({
  agent: createMockAgent(systemClock, chosenMockScenario),
  web: createMockWeb(systemClock),
  store,
  clock: systemClock,
  network: { isOnline: () => navigator.onLine },
});

// Open the side panel when the toolbar button is clicked.
chrome.runtime.onInstalled.addListener(() => {
  chrome.sidePanel
    .setPanelBehavior({ openPanelOnActionClick: true })
    .catch((error: unknown) => console.error('Could not set side panel behaviour', error));
});

const logError = (what: string) => (error: unknown) => console.error(what, error);

// Keeps the keep-alive alarm only while a Run is active.
const syncKeepAlive = () =>
  keepAliveWhileActive(chrome.alarms, store).catch(logError('Could not update the keep-alive alarm'));

// Each time the service worker starts: interrupt the active Run after a
// browser restart, or carry on with it (ADR 0006). Commands and alarms wait
// for this, so they never act on a Run that is about to be interrupted.
const recovered = recoverOnStart(engine, chrome.storage.session)
  .catch(logError('Could not recover the active Run'))
  .then(syncKeepAlive);

// Listeners must be registered synchronously at the top level so Chrome
// delivers messages and alarms that wake a stopped service worker.
chrome.runtime.onMessage.addListener((message: unknown) => {
  const command = parseCommand(message);
  if (!command) return;
  void recovered.then(async () => {
    if (command.type === 'start' || command.type === 'resume')
      await startKeepAlive(chrome.alarms).catch(logError('Could not start the keep-alive alarm'));
    await handleCommand(command, engine).catch((error: unknown) =>
      console.error('Command failed', command, error),
    );
    await syncKeepAlive();
  });
  // No sendResponse: commands are one-way.
});

// Waking up is enough to continue a Run the browser stopped; if this service
// worker is already working on it, nothing more happens.
chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name !== KEEP_ALIVE_ALARM) return;
  void recovered.then(async () => {
    await syncKeepAlive();
    await engine.continueActiveRun().catch(logError('Could not continue the Run'));
    await syncKeepAlive();
  });
});
