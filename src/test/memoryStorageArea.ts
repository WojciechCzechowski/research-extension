import type { StorageArea } from '../background/store';

// An in-memory chrome.storage area. Values are cloned on the way in and out,
// like Chrome's own storage, so callers can't share objects with it.
export function createMemoryStorageArea(
  onChanged: (changes: Record<string, chrome.storage.StorageChange>) => void = () => {},
): StorageArea & { remove(key: string): Promise<void> } {
  const data: Record<string, unknown> = {};

  return {
    // Like chrome.storage: a key, a list of keys, or null for everything.
    async get(keys: string | string[] | null) {
      const wanted = keys === null ? Object.keys(data) : [keys].flat();
      return Object.fromEntries(
        wanted.filter((key) => key in data).map((key) => [key, structuredClone(data[key])]),
      );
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
