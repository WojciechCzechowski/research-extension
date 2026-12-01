import type { Action } from '../shared/contract';
import type { Page, Run, SearchResult } from '../shared/run';

// The five interfaces the Run engine depends on. Mock mode and tests supply
// fakes for all of them; own-key mode supplies real ones (SPEC.md, "Modules").

// Decides the next Action and writes the Report. It never carries anything out.
export interface Agent {
  decide(run: Run): Promise<Action>;
  writeReport(run: Run): AsyncIterable<string>;
}

export interface Web {
  search(query: string): Promise<SearchResult[]>;
  readPage(url: string): Promise<Page>;
}

// Only the service worker writes Runs (ADR 0007).
export interface Store {
  // Undefined when the Run is missing or fails validation.
  getRun(id: string): Promise<Run | undefined>;
  // The Run that is still working or paused, if there is one (see `isActive`).
  getActiveRun(): Promise<Run | undefined>;
  // Saves a new Run and adds it to the index.
  addRun(run: Run): Promise<void>;
  saveRun(run: Run): Promise<void>;
}

export interface Clock {
  now(): number;
  sleep(ms: number): Promise<void>;
}

// Not used by the engine yet: the `paused` state arrives in ticket 12.
export interface Network {
  isOnline(): boolean;
}
