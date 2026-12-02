import { LIMIT_NAMES } from '../shared/limits';
import type { Run } from '../shared/run';
import type { Store } from './interfaces';

// Seam 1 (SPEC.md): the browser notification, faked in tests.
export interface Notifier {
  show(notification: { id: string; title: string; message: string }): void;
}

// Whether the side panel is open at this moment.
export interface PanelPresence {
  isOpen(): boolean;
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
// Only the first save of an ended Run counts, so a repeated save stays quiet.
export function withFinishNotification(
  store: Store,
  notifier: Notifier,
  panel: PanelPresence,
): Store {
  const notified = new Set<string>();
  return {
    ...store,
    async saveRun(run) {
      await store.saveRun(run);
      const message = endedMessage(run);
      if (message === undefined || notified.has(run.id)) return;
      notified.add(run.id);
      if (panel.isOpen()) return;
      notifier.show({ id: run.id, title: run.question, message });
    },
  };
}

// Counts the side panel's open connections. The panel connects while it is
// open and Chrome disconnects it when it closes.
export const PANEL_PORT_NAME = 'sidepanel';

export function createPanelPresence() {
  const ports = new Set<unknown>();
  return {
    isOpen: () => ports.size > 0,
    connected(port: { name: string; onDisconnect: { addListener(cb: () => void): void } }) {
      if (port.name !== PANEL_PORT_NAME) return;
      ports.add(port);
      port.onDisconnect.addListener(() => ports.delete(port));
    },
  };
}
