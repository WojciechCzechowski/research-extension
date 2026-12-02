import { useEffect, useState } from 'react';

// The user's Anthropic API key (SPEC.md, "Security"). It lives in
// chrome.storage.session, which the browser clears when it closes, unless the
// user ticks "Remember key on this device"; then it lives in chrome.storage.local.
// Never chrome.storage.sync, which would copy it to the user's other devices.

export const API_KEY_KEY = 'apiKey';
export const REMEMBER_KEY_KEY = 'rememberApiKey';

// The subset of a storage area this module uses, so tests can pass in-memory ones.
export type KeyArea = {
  get(key: string): Promise<Record<string, unknown>>;
  set(items: Record<string, unknown>): Promise<void>;
  remove(key: string): Promise<void>;
};

export type KeyAreas = { session: KeyArea; local: KeyArea };

const browserAreas = (): KeyAreas => ({ session: chrome.storage.session, local: chrome.storage.local });

export function looksLikeApiKey(key: string): boolean {
  return /^sk-ant-\S{8,}$/.test(key);
}

export async function saveApiKey(
  key: string,
  remember: boolean,
  areas: KeyAreas = browserAreas(),
): Promise<void> {
  const keep = remember ? areas.local : areas.session;
  const drop = remember ? areas.session : areas.local;
  await keep.set({ [API_KEY_KEY]: key });
  await areas.local.set({ [REMEMBER_KEY_KEY]: remember });
  await drop.remove(API_KEY_KEY);
}

export async function removeApiKey(areas: KeyAreas = browserAreas()): Promise<void> {
  await areas.session.remove(API_KEY_KEY);
  await areas.local.remove(API_KEY_KEY);
}

export async function loadApiKey(areas: KeyAreas = browserAreas()): Promise<string | undefined> {
  for (const area of [areas.session, areas.local]) {
    const stored = (await area.get(API_KEY_KEY))[API_KEY_KEY];
    if (typeof stored === 'string' && stored) return stored;
  }
  return undefined;
}

// Whether a key is saved and whether it is remembered. The key itself never
// reaches the UI: the panel only needs to say that one is there.
export function useApiKeyStatus(): { saved: boolean; remembered: boolean } | undefined {
  const [status, setStatus] = useState<{ saved: boolean; remembered: boolean }>();
  useEffect(() => {
    let active = true;
    const read = async () => {
      const areas = browserAreas();
      const saved = (await loadApiKey(areas)) !== undefined;
      const remembered = (await areas.local.get(API_KEY_KEY))[API_KEY_KEY] !== undefined;
      if (active) setStatus({ saved, remembered });
    };
    const onChanged = () => void read().catch((error: unknown) => console.error('Could not read the key', error));
    onChanged();
    chrome.storage.onChanged.addListener(onChanged);
    return () => {
      active = false;
      chrome.storage.onChanged.removeListener(onChanged);
    };
  }, []);
  return status;
}
