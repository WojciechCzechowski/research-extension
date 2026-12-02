import type { RunEngine } from './engine';
import type { StorageArea } from './store';

// Set in `chrome.storage.session`, which the browser empties when it restarts,
// so a service worker can tell a browser restart from being stopped and woken.
export const SERVICE_WORKER_STARTED_KEY = 'serviceWorkerStarted';

// What the service worker does with the active Run each time it starts
// (ADR 0006). After a browser restart the Run waits as `interrupted` for the
// user to resume it; after the browser only stopped the service worker, the
// Run carries on by itself. Resolves once the Run is interrupted or claimed,
// not when it finishes, so commands are not held up behind it.
export async function recoverOnStart(engine: RunEngine, session: StorageArea): Promise<void> {
  const startedBefore =
    (await session.get(SERVICE_WORKER_STARTED_KEY))[SERVICE_WORKER_STARTED_KEY] === true;
  if (!startedBefore) {
    await engine.interruptActiveRun();
    await session.set({ [SERVICE_WORKER_STARTED_KEY]: true });
    return;
  }
  engine
    .continueActiveRun()
    .catch((error: unknown) => console.error('Could not continue the Run', error));
}
