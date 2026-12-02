import { isActive } from '../../shared/run';
import type { Store } from '../interfaces';

// Wraps the Store so that saving a Run that is no longer active (done, failed,
// cancelled or interrupted) removes the "Research" tab group, whatever the
// final status. A group that is already gone is no problem.
export function withTabCleanup(store: Store, removeGroup: () => Promise<void>): Store {
  return {
    ...store,
    async saveRun(run) {
      await store.saveRun(run);
      if (isActive(run)) return;
      await removeGroup().catch((error: unknown) => console.error('Could not remove the Research tabs', error));
    },
  };
}
