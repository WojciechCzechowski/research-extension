import type { Command } from '../shared/commands';
import { isPingState, PING_STATE_KEY, type PingState } from '../shared/pingState';

// The service worker is the only writer to storage (ADR 0007).
// The storage area is passed in so tests can use an in-memory one.
export type StorageArea = {
  get(key: string): Promise<Record<string, unknown>>;
  set(items: Record<string, unknown>): Promise<void>;
};

export async function handleCommand(
  command: Command,
  storage: StorageArea,
  now: () => number = Date.now,
): Promise<void> {
  switch (command.type) {
    case 'ping': {
      const stored = (await storage.get(PING_STATE_KEY))[PING_STATE_KEY];
      const previous = isPingState(stored) ? stored.count : 0;
      const next: PingState = { count: previous + 1, lastPingAt: now() };
      await storage.set({ [PING_STATE_KEY]: next });
      return;
    }
  }
}
