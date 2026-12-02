import { loadApiKey, reportKeyProblem } from '../shared/apiKey';
import { parseCommand } from '../shared/commands';
import {
  LIMITS_KEY,
  limitsOf,
  MOCK_SCENARIO_KEY,
  MODE_KEY,
  MODEL_KEY,
  mockScenarioOf,
  modelOf,
  modeOf,
  type MockScenario,
} from '../shared/settings';
import { createByokAgent } from './byok/byokAgent';
import { createRunEngine } from './engine';
import { handleCommand } from './handleCommand';
import { createKeepAlive, KEEP_ALIVE_ALARM } from './keepAlive';
import { createMockAgent } from './mock/mockAgent';
import { createMockWeb } from './mock/mockWeb';
import { createModeAgent } from './modeAgent';
import { recoverOnStart } from './recovery';
import { createStorageStore } from './store';
import { systemClock } from './systemClock';

// The Mock scenario chosen in the settings; the Happy path until one is chosen.
async function chosenMockScenario(): Promise<MockScenario> {
  return mockScenarioOf((await chrome.storage.local.get(MOCK_SCENARIO_KEY))[MOCK_SCENARIO_KEY]);
}

// The limits chosen in the settings, read each time research begins or continues.
async function chosenLimits() {
  return limitsOf((await chrome.storage.local.get(LIMITS_KEY))[LIMITS_KEY]);
}

const store = createStorageStore(chrome.storage.local);

// The Agent of the chosen mode: scripted in Mock mode, the model with an own key.
const agent = createModeAgent(
  {
    mock: createMockAgent(systemClock, chosenMockScenario),
    ownKey: createByokAgent({
      settings: async () => ({
        apiKey: await loadApiKey(),
        model: modelOf((await chrome.storage.local.get(MODEL_KEY))[MODEL_KEY]),
      }),
      reportKeyProblem: (problem) => reportKeyProblem(problem),
    }),
  },
  async () => modeOf((await chrome.storage.local.get(MODE_KEY))[MODE_KEY]),
);

const engine = createRunEngine({
  agent,
  web: createMockWeb(systemClock),
  store,
  clock: systemClock,
  network: { isOnline: () => navigator.onLine },
  limits: chosenLimits,
});

// Open the side panel when the toolbar button is clicked.
chrome.runtime.onInstalled.addListener(() => {
  chrome.sidePanel
    .setPanelBehavior({ openPanelOnActionClick: true })
    .catch((error: unknown) => console.error('Could not set side panel behaviour', error));
});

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
