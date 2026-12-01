import type { Action } from '../shared/contract';
import type { LimitKind, Page, Run, SearchResult, StepFailureCode } from '../shared/run';
import type { Source } from '../shared/sources';

// The five interfaces the Run engine depends on. Mock mode and tests supply
// fakes for all of them; own-key mode supplies real ones (SPEC.md, "Modules").

// Decides the next Action and writes the Report. It never carries anything out.
export interface Agent {
  // Rejects with `InvalidAgentReply` when the reply is not a valid tool call.
  decide(run: Run): Promise<Action>;
  // Streams the Report as plain text with `[n]` Citation markers, where n is a
  // Source's number. A separate call from `finish` (ADR 0004).
  writeReport(brief: ReportBrief): AsyncIterable<string>;
}

// What `Agent.decide` rejects with when the model's reply is not one valid
// tool call: text instead of a call, or a call that fails validation. The
// engine retries the decision once, then fails the Run (SPEC.md, "Agent").
export class InvalidAgentReply extends Error {
  constructor() {
    super('The Agent did not reply with a valid tool call');
    this.name = 'InvalidAgentReply';
  }
}

// What the Report is written from: all Notes plus capped excerpts of the
// Sources (ADR 0005), in the language `finish` chose.
export type ReportBrief = {
  question: string;
  language: string;
  // Set when the research ended at a limit; the Report must say so.
  stoppedAtLimit?: LimitKind;
  notes: string[];
  sources: Array<Omit<Source, 'text'> & { excerpt: string }>;
};

// What `Web` throws when one Step cannot be carried out. The engine records it
// on the Step and the Run continues; any other error is not a Step failure.
export class WebFailure extends Error {
  constructor(readonly code: StepFailureCode) {
    super(code);
    this.name = 'WebFailure';
  }
}

// Both methods reject with a `WebFailure` when the Step fails.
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
