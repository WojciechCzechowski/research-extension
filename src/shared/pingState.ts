// What the service worker stores in answer to a `ping` command.
// Temporary: removed together with the `ping` command once Runs exist.

export const PING_STATE_KEY = 'pingState';

export type PingState = {
  count: number;
  lastPingAt: number;
};

export function isPingState(value: unknown): value is PingState {
  if (typeof value !== 'object' || value === null) return false;
  const { count, lastPingAt } = value as Record<string, unknown>;
  return typeof count === 'number' && typeof lastPingAt === 'number';
}
