import { useEffect, useState } from 'react';

// The user's Anthropic API key (SPEC.md, "Security"). It lives in
// chrome.storage.session, which the browser clears when it closes, unless the
// user ticks "Remember key on this device"; then it lives in chrome.storage.local.
// Never chrome.storage.sync, which would copy it to the user's other devices.

export const API_KEY_KEY = 'apiKey';
export const REMEMBER_KEY_KEY = 'rememberApiKey';
// Set by the service worker when a Run fails with `auth_failed`, so the panel
// can say what went wrong next to the key field. Saving or removing a key
// clears it. Kept in chrome.storage.local; it never holds the key itself.
export const KEY_PROBLEM_KEY = 'apiKeyProblem';

export const keyProblems = ['missing', 'rejected'] as const;
export type KeyProblem = (typeof keyProblems)[number];
export function isKeyProblem(value: unknown): value is KeyProblem {
  return keyProblems.some((problem) => problem === value);
}

// What the panel says under the key field, and what to do about it.
export const KEY_PROBLEM_MESSAGES: Record<KeyProblem, string> = {
  missing: 'No API key is saved. Paste your Anthropic API key here, save it, then start a new Run.',
  rejected:
    'Anthropic did not accept this key. It may be mistyped, revoked, or lack access to the chosen model. Copy a valid key from console.anthropic.com (API keys), save it here, then start a new Run.',
};

// What the research view says when a Run found a key problem; the details
// are shown next to the key field in Settings.
export const KEY_PROBLEM_NOTICES: Record<KeyProblem, string> = {
  missing: 'No API key is saved. Open Settings to add one.',
  rejected: 'Anthropic did not accept your API key. Open Settings to fix it.',
};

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
  await areas.local.remove(KEY_PROBLEM_KEY);
}

export async function removeApiKey(areas: KeyAreas = browserAreas()): Promise<void> {
  await areas.session.remove(API_KEY_KEY);
  await areas.local.remove(API_KEY_KEY);
  await areas.local.remove(KEY_PROBLEM_KEY);
}

export async function reportKeyProblem(
  problem: KeyProblem,
  local: KeyArea = chrome.storage.local,
): Promise<void> {
  await local.set({ [KEY_PROBLEM_KEY]: problem });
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
