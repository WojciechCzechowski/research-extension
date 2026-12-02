import { LIMIT_NAMES } from '../shared/limits';
import type { Run } from '../shared/run';
import type { Store } from './interfaces';

// Seam 1 (SPEC.md): the browser notification, faked in tests.
export interface Notifier {
  show(notification: { id: string; title: string; message: string }): void;
}

// Whether the panel is open at this moment.
export interface PanelPresence {
  isOpen(): Promise<boolean>;
}

// What the notification says about how the Run ended, in plain language.
// Undefined for a Run that has not ended or that the user ended themselves.
export function endedMessage(run: Run): string | undefined {
  switch (run.status) {
    case 'done':
      return run.stoppedAtLimit
        ? `Your report is ready. The research stopped at the ${LIMIT_NAMES[run.stoppedAtLimit]}.`
        : 'Your report is ready.';
    case 'failed':
      return run.error.retryable
        ? 'The research stopped because of an error. Open the panel to resume it.'
        : 'The research stopped because of an error. Open the panel to see what happened.';
    default:
      return undefined;
  }
}

// Wraps the Store so that saving a Run that has just ended (done or failed)
// shows a notification, but only when the side panel is closed at that moment.
// "Just ended" is read from storage (ADR 0007): the saved Run had not ended
// yet, so a resumed Run that ends again notifies again and a repeated save
// stays quiet.
export function withFinishNotification(
  store: Store,
  notifier: Notifier,
  panel: PanelPresence,
): Store {
  return {
    ...store,
    async saveRun(run) {
      const message = endedMessage(run);
      const justEnded =
        message !== undefined && (await store.getRun(run.id))?.status !== run.status;
      await store.saveRun(run);
      if (message === undefined || !justEnded) return;
      if (await panel.isOpen()) return;
      notifier.show({ id: run.id, title: run.question, message });
    },
  };
}

// The panel is open when the browser has a context showing the panel page: the
// side panel, or a tab where the browser has no side panel (ticket 26). Asked
// of the browser each time, so nothing here can fall out of step (ADR 0007).
// Any open panel counts, in any window: one Run is active at a time.
export function createPanelPresence(
  runtime: {
    getContexts(filter: {
      contextTypes: Array<'SIDE_PANEL' | 'TAB'>;
      documentUrls: string[];
    }): Promise<unknown[]>;
  },
  panelUrl: string,
): PanelPresence {
  return {
    isOpen: async () =>
      (await runtime.getContexts({ contextTypes: ['SIDE_PANEL', 'TAB'], documentUrls: [panelUrl] }))
        .length > 0,
  };
}
