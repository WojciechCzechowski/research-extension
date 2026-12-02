import type { Store } from './interfaces';

// While a Run is active, a recurring alarm wakes a stopped service worker so
// it can continue the Run (ADR 0006). Chrome 120+ allows alarms every 30s;
// older versions round a packed extension's alarm up to one minute.
export const KEEP_ALIVE_ALARM = 'keepAlive';
const KEEP_ALIVE_PERIOD_MINUTES = 0.5;

// The subset of chrome.alarms used here, so tests can pass a fake.
export type Alarms = {
  create(name: string, info: { periodInMinutes: number }): Promise<void>;
  clear(name: string): Promise<boolean>;
};

// Called as a Run starts or is resumed, before it has been saved as active.
export async function startKeepAlive(alarms: Alarms): Promise<void> {
  await alarms.create(KEEP_ALIVE_ALARM, { periodInMinutes: KEEP_ALIVE_PERIOD_MINUTES });
}

// Keeps the alarm while a Run is active and clears it once none is.
export async function keepAliveWhileActive(alarms: Alarms, store: Store): Promise<void> {
  if (await store.getActiveRun()) await startKeepAlive(alarms);
  else await alarms.clear(KEEP_ALIVE_ALARM);
}
