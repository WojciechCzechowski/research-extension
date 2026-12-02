import { vi } from 'vitest';
import { createMemoryStorageArea } from './memoryStorageArea';

type ChangeListener = (
  changes: Record<string, chrome.storage.StorageChange>,
  areaName: chrome.storage.AreaName,
) => void;

// A small in-memory stand-in for the chrome APIs the UI and service worker use.
// `sentMessages` records commands; `storage.local.set` fires onChanged like Chrome does.
export function installFakeChrome() {
  const listeners = new Set<ChangeListener>();
  const sentMessages: unknown[] = [];
  const local = createMemoryStorageArea((changes) => {
    for (const listener of listeners) listener(changes, 'local');
  });

  const session = createMemoryStorageArea((changes) => {
    for (const listener of listeners) listener(changes, 'session');
  });

  const fake = {
    runtime: {
      sendMessage: vi.fn(async (message: unknown) => {
        sentMessages.push(message);
      }),
    },
    storage: {
      local,
      session,
      onChanged: {
        addListener: (listener: ChangeListener) => listeners.add(listener),
        removeListener: (listener: ChangeListener) => listeners.delete(listener),
      },
    },
  };

  vi.stubGlobal('chrome', fake);
  return { storage: local, session, sentMessages };
}
