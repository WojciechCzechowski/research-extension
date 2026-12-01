import { useEffect, useState } from 'react';

// Reads one chrome.storage.local key and follows it through onChanged.
// The UI is a view of storage (ADR 0007): this is the only way it gets data.
// Values that fail `isValid` are treated as missing. With no key, nothing is read.
export function useStoredValue<T>(
  key: string | undefined,
  isValid: (value: unknown) => value is T,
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
      if (areaName !== 'local' || !change) return;
      // A change can arrive before the initial read resolves; the change is newer.
      initialReadWanted = false;
      accept(change.newValue);
    };

    chrome.storage.onChanged.addListener(onChanged);
    chrome.storage.local
      .get(key)
      .then((items) => {
        if (initialReadWanted) accept(items[key]);
      })
      .catch((error: unknown) => console.error('Could not read storage', key, error));

    return () => {
      initialReadWanted = false;
      chrome.storage.onChanged.removeListener(onChanged);
    };
  }, [key, isValid]);

  return value;
}
