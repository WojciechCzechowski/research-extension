import type { Agent, Clock, Network, Page, Store, Web } from '../background/interfaces';
import { createStorageStore, type StorageArea } from '../background/store';
import type { Action } from '../shared/contract';
import type { Run, SearchResult } from '../shared/run';
import { createMemoryStorageArea } from './memoryStorageArea';

// Fakes for the Run engine's interfaces (SPEC.md, "Seam 1").

// Plays back a fixed list of Actions, then writes the Report in the given chunks.
// `seenRuns` records the Run the Agent was shown at each decision.
export function scriptedAgent(actions: Action[], reportChunks: string[]) {
  const remaining = [...actions];
  const seenRuns: Run[] = [];
  const agent: Agent = {
    async decide(run) {
      seenRuns.push(structuredClone(run));
      const next = remaining.shift();
      if (!next) throw new Error('The scripted Agent has no Actions left');
      return next;
    },
    async *writeReport() {
      yield* reportChunks;
    },
  };
  return { agent, seenRuns };
}

export function fakeWeb(
  searchResults: Record<string, SearchResult[]>,
  pages: Record<string, Page>,
): Web {
  return {
    async search(query) {
      return searchResults[query] ?? [];
    },
    async readPage(url) {
      const page = pages[url];
      if (!page) throw new Error(`No fake page for ${url}`);
      return page;
    },
  };
}

// Time only moves when told to; `sleep` moves it forward and resolves at once.
export function testClock(start = 1_000) {
  let now = start;
  const clock: Clock & { advance(ms: number): void } = {
    now: () => now,
    advance(ms) {
      now += ms;
    },
    async sleep(ms) {
      now += ms;
    },
  };
  return clock;
}

export const onlineNetwork: Network = { isOnline: () => true };

export function inMemoryStore(area: StorageArea = createMemoryStorageArea()): Store {
  return createStorageStore(area);
}
