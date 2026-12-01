import { vi } from 'vitest';
import type { StorageArea } from '../background/handleCommand';

type ChangeListener = (
  changes: Record<string, chrome.storage.StorageChange>,
  areaName: chrome.storage.AreaName,
) => void;

// A small in-memory stand-in for the chrome APIs the UI and service worker use.
// `sentMessages` records commands; `storage.local.set` fires onChanged like Chrome does.
export function installFakeChrome() {
  const data: Record<string, unknown> = {};
  const listeners = new Set<ChangeListener>();
  const sentMessages: unknown[] = [];

  const local: StorageArea = {
    async get(key: string) {
      return key in data ? { [key]: structuredClone(data[key]) } : {};
    },
    async set(items: Record<string, unknown>) {
      const changes: Record<string, chrome.storage.StorageChange> = {};
      for (const [key, newValue] of Object.entries(items)) {
        changes[key] = { oldValue: data[key], newValue: structuredClone(newValue) };
        data[key] = structuredClone(newValue);
      }
      for (const listener of listeners) listener(changes, 'local');
    },
  };

  const fake = {
    runtime: {
      sendMessage: vi.fn(async (message: unknown) => {
        sentMessages.push(message);
      }),
    },
    storage: {
      local,
      onChanged: {
        addListener: (listener: ChangeListener) => listeners.add(listener),
        removeListener: (listener: ChangeListener) => listeners.delete(listener),
      },
    },
  };

  vi.stubGlobal('chrome', fake);
  return { storage: local, sentMessages };
}
