import type { Action } from '../shared/contract';
import type { LimitKind, Page, Run, RunFailureCode, SearchResult, StepFailureCode } from '../shared/run';
import type { Source } from '../shared/sources';

// The five interfaces the Run engine depends on. Mock mode and tests supply
// fakes for all of them; own-key mode supplies real ones (SPEC.md, "Modules").

// Decides the next Action and writes the Report. It never carries anything out.
// Both methods reject with `AgentFailure` when the model's service fails. An
// Agent never retries by itself: the engine is the only layer that does (ADR 0012).
export interface Agent {
  // Rejects with `InvalidAgentReply` when the reply is not a valid tool call.
  decide(run: Run): Promise<Action>;
  // Streams the Report as plain text with `[n]` Citation markers, where n is a
  // Source's number. A separate call from `finish` (ADR 0004). An empty chunk
  // is activity with no text, such as the model thinking: it keeps a slow start
  // from being taken for a stall (ADR 0012).
  writeReport(brief: ReportBrief): AsyncIterable<string>;
}

// The ways the model's service can fail a call. A timeout is not among them:
// the engine times calls out itself (`agent_timeout`).
export type AgentFailureCode = Extract<
  RunFailureCode,
  'rate_limited' | 'connection_error' | 'auth_failed' | 'refused' | 'request_rejected'
>;

// What `Agent` rejects with when the model's service fails a call. A rate
// limit is retried by the engine, waiting at least `retryAfterMs` when the
// service said how long to wait; any other failure fails the Run.
export class AgentFailure extends Error {
  constructor(
    readonly code: AgentFailureCode,
    readonly retryAfterMs?: number,
  ) {
    super(code);
    this.name = 'AgentFailure';
  }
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
  // The Run the Report is for, so an Agent can keep per-Run choices (mode, model).
  runId: string;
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
  // Ends once `ms` have passed, to time out work waited on alongside it
  // (ADR 0012). `cancel` stops it once the work is over.
  startTimer(ms: number): Timer;
}

export type Timer = { expired: Promise<void>; cancel(): void };

// Whether the browser is online. The engine pauses a Run while it is not.
export interface Network {
  isOnline(): boolean;
}
