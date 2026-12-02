import { useEffect, useState } from 'react';

// Reads one chrome.storage key (local unless another area is named) and
// follows it through onChanged. The UI is a view of storage (ADR 0007): this
// and `useStoredValueOnOpen` are the only ways it gets data. Values that fail
// `isValid` are treated as missing. With no key, nothing is read.
export function useStoredValue<T>(
  key: string | undefined,
  isValid: (value: unknown) => value is T,
  area: 'local' | 'session' = 'local',
): T | undefined {
  const [value, setValue] = useState<T | undefined>(undefined);

  useEffect(() => {
    setValue(undefined);
    if (key === undefined) return;
    let initialReadWanted = true;
    const accept = (raw: unknown) => setValue(isValid(raw) ? raw : undefined);

    const onChanged = (
      changes: Record<string, chrome.storage.StorageChange>,
      areaName: chrome.storage.AreaName,
    ) => {
      const change = changes[key];
      if (areaName !== area || !change) return;
      // A change can arrive before the initial read resolves; the change is newer.
      initialReadWanted = false;
      accept(change.newValue);
    };

    chrome.storage.onChanged.addListener(onChanged);
    chrome.storage[area]
      .get(key)
      .then((items) => {
        if (initialReadWanted) accept(items[key]);
      })
      .catch((error: unknown) => console.error('Could not read storage', key, error));

    return () => {
      initialReadWanted = false;
      chrome.storage.onChanged.removeListener(onChanged);
    };
  }, [key, isValid, area]);

  return value;
}

// One chrome.storage.local key as it was when the panel opened, read once and
// not followed: `undefined` until read, `null` when missing or invalid.
export function useStoredValueOnOpen<T>(
  key: string,
  isValid: (value: unknown) => value is T,
): T | null | undefined {
  const [value, setValue] = useState<T | null>();

  useEffect(() => {
    let current = true;
    chrome.storage.local
      .get(key)
      .then((items) => {
        if (current) setValue(isValid(items[key]) ? (items[key] as T) : null);
      })
      .catch((error: unknown) => {
        console.error('Could not read storage', key, error);
        if (current) setValue(null);
      });
    return () => {
      current = false;
    };
  }, [key, isValid]);

  return value;
}
