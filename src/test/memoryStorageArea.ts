import type { StorageArea } from '../background/store';

// An in-memory chrome.storage area. Values are cloned on the way in and out,
// like Chrome's own storage, so callers can't share objects with it.
export function createMemoryStorageArea(
  onChanged: (changes: Record<string, chrome.storage.StorageChange>) => void = () => {},
): StorageArea & { remove(key: string): Promise<void> } {
  const data: Record<string, unknown> = {};

  return {
    async get(key: string) {
      return key in data ? { [key]: structuredClone(data[key]) } : {};
    },
    async set(items: Record<string, unknown>) {
      const changes: Record<string, chrome.storage.StorageChange> = {};
      for (const [key, newValue] of Object.entries(items)) {
        changes[key] = {
          oldValue: data[key],
          newValue: structuredClone(newValue),
        };
        data[key] = structuredClone(newValue);
      }
      onChanged(changes);
    },
    async remove(key: string) {
      if (!(key in data)) return;
      const oldValue = data[key];
      delete data[key];
      onChanged({ [key]: { oldValue } });
    },
  };
}
