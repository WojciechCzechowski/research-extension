import {
  WebFailure,
  type Agent,
  type Clock,
  type Network,
  type ReportBrief,
  type Store,
  type Web,
} from '../background/interfaces';
import { createStorageStore, type StorageArea } from '../background/store';
import type { Action } from '../shared/contract';
import type { Page, Run, SearchResult, StepFailureCode } from '../shared/run';
import { createMemoryStorageArea } from './memoryStorageArea';

// Fakes for the Run engine's interfaces (SPEC.md, "Seam 1").

// Plays back a fixed list of Actions, then writes the Report in the given chunks.
// `seenRuns` records the Run the Agent was shown at each decision, and
// `seenBriefs` what it was given to write the Report from.
export function scriptedAgent(actions: Action[], reportChunks: string[]) {
  const remaining = [...actions];
  const seenRuns: Run[] = [];
  const seenBriefs: ReportBrief[] = [];
  const agent: Agent = {
    async decide(run) {
      seenRuns.push(structuredClone(run));
      const next = remaining.shift();
      if (!next) throw new Error('The scripted Agent has no Actions left');
      return next;
    },
    async *writeReport(brief) {
      seenBriefs.push(structuredClone(brief));
      yield* reportChunks;
    },
  };
  return { agent, seenRuns, seenBriefs };
}

export function fakeWeb(
  searchResults: Record<string, SearchResult[]>,
  pages: Record<string, Page | { failure: StepFailureCode }>,
): Web {
  return {
    async search(query) {
      return searchResults[query] ?? [];
    },
    async readPage(url) {
      const page = pages[url];
      if (!page) throw new Error(`No fake page for ${url}`);
      if ('failure' in page) throw new WebFailure(page.failure);
      return page;
    },
  };
}

// Time only moves when someone sleeps: `sleep` moves it forward and resolves
// at once, so delays cost nothing in tests and timestamps stay deterministic.
// Its timers never expire: work waited on is never too slow. A test of a
// timeout uses `manualClock`.
export function testClock(start = 1_000): Clock {
  let now = start;
  return {
    now: () => now,
    async sleep(ms) {
      now += ms;
    },
    startTimer: () => ({ expired: new Promise<void>(() => {}), cancel: () => {} }),
  };
}

// Time only moves when the test calls `advance`; sleeps and timers end once
// their time has come. For code that waits alongside other work, such as a delayed save.
export function manualClock(start = 0) {
  let now = start;
  const timers: Array<{ due: number; resolve: () => void }> = [];
  const sleep = (ms: number) =>
    new Promise<void>((resolve) => timers.push({ due: now + ms, resolve }));
  const clock: Clock = {
    now: () => now,
    sleep,
    startTimer(ms) {
      let timer: { due: number; resolve: () => void } | undefined;
      const expired = new Promise<void>((resolve) => {
        timer = { due: now + ms, resolve };
        timers.push(timer);
      });
      return {
        expired,
        cancel() {
          const index = timer ? timers.indexOf(timer) : -1;
          if (index >= 0) timers.splice(index, 1);
        },
      };
    },
  };
  const advance = (ms: number) => {
    now += ms;
    for (const timer of timers.filter(({ due }) => due <= now)) {
      timers.splice(timers.indexOf(timer), 1);
      timer.resolve();
    }
  };
  return { clock, advance };
}

export const onlineNetwork: Network = { isOnline: () => true };

// A Network the test switches on and off.
export function toggleableNetwork(online = true): Network & { setOnline(online: boolean): void } {
  return {
    isOnline: () => online,
    setOnline(next) {
      online = next;
    },
  };
}

export function inMemoryStore(area: StorageArea = createMemoryStorageArea()): Store {
  return createStorageStore(area);
}

// A Store that keeps a copy of every Run saved to it, in order.
export function recordingStore(inner: Store = inMemoryStore()) {
  const saved: Run[] = [];
  const store: Store = {
    ...inner,
    async addRun(run) {
      saved.push(structuredClone(run));
      await inner.addRun(run);
    },
    async saveRun(run) {
      saved.push(structuredClone(run));
      await inner.saveRun(run);
    },
  };
  return { store, saved };
}

// The saved Runs that carried a Report without being done. A Report is saved
// once, complete, with the Run that is done (ADR 0013), so this stays empty.
export function reportsSavedBeforeDone(saved: Run[]): Run[] {
  return saved.filter((run) => run.status !== 'done' && 'report' in run);
}
