// While a Run is active, a recurring alarm wakes a stopped service worker so
// it can continue the Run (ADR 0006). Chrome 120+ allows alarms every 30s;
// older versions round a packed extension's alarm up to one minute. A `paused`
// Run keeps the alarm too: it is how being back online is checked (ticket 12).
export const KEEP_ALIVE_ALARM = 'keepAlive';
const KEEP_ALIVE_PERIOD_MINUTES = 0.5;

// The subset of chrome.alarms used here, so tests can pass a fake.
export type Alarms = {
  create(name: string, info: { periodInMinutes: number }): Promise<void>;
  clear(name: string): Promise<boolean>;
};

// `update` sets the alarm while `isNeeded` says so and clears it otherwise.
// Updates run one at a time, so a slow update that found no Run can never
// clear the alarm after a later one has set it for a Run that just started.
export function createKeepAlive(alarms: Alarms, isNeeded: () => Promise<boolean>) {
  let updates = Promise.resolve();
  return {
    update(): Promise<void> {
      updates = updates
        .then(async () => {
          if (await isNeeded())
            await alarms.create(KEEP_ALIVE_ALARM, { periodInMinutes: KEEP_ALIVE_PERIOD_MINUTES });
          else await alarms.clear(KEEP_ALIVE_ALARM);
        })
        .catch((error: unknown) => console.error('Could not update the keep-alive alarm', error));
      return updates;
    },
  };
}
