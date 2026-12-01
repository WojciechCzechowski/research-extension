import { isActive, isRunIndex, RUN_INDEX_KEY, runKey, runSchema, type Run } from '../shared/run';
import type { Store } from './interfaces';

// The subset of chrome.storage.StorageArea the Store uses, so tests can pass
// an in-memory one.
export type StorageArea = {
  get(key: string): Promise<Record<string, unknown>>;
  set(items: Record<string, unknown>): Promise<void>;
};

// One key per Run plus an index of Run ids (ADR 0007).
export function createStorageStore(area: StorageArea): Store {
  async function getRun(id: string) {
    const stored = (await area.get(runKey(id)))[runKey(id)];
    const parsed = runSchema.safeParse(stored);
    return parsed.success ? parsed.data : undefined;
  }

  return {
    getRun,

    async getActiveRun() {
      const stored = (await area.get(RUN_INDEX_KEY))[RUN_INDEX_KEY];
      for (const id of (isRunIndex(stored) ? stored : []).toReversed()) {
        const run = await getRun(id);
        if (run && isActive(run)) return run;
      }
      return undefined;
    },

    async addRun(run: Run) {
      const stored = (await area.get(RUN_INDEX_KEY))[RUN_INDEX_KEY];
      const index = isRunIndex(stored) ? stored : [];
      // Run first, so the index never points at a Run that isn't there.
      await area.set({ [runKey(run.id)]: run });
      await area.set({ [RUN_INDEX_KEY]: [...index, run.id] });
    },

    async saveRun(run: Run) {
      await area.set({ [runKey(run.id)]: run });
    },
  };
}
