import type { Clock } from './interfaces';

export const systemClock: Clock = {
  now: () => Date.now(),
  sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  startTimer(ms) {
    let handle: ReturnType<typeof setTimeout> | undefined;
    const expired = new Promise<void>((resolve) => (handle = setTimeout(resolve, ms)));
    return { expired, cancel: () => clearTimeout(handle) };
  },
};
