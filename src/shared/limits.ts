import type { LimitKind, RunAgent } from './run';
import type { Model } from './settings';

// The limits a Run works within. These are the defaults; the user can change them in the settings.
export const DEFAULT_LIMITS = {
  maxSteps: 20,
  maxPages: 8,
  maxRunMs: 10 * 60_000,
} as const;
export type Limits = { maxSteps: number; maxPages: number; maxRunMs: number };

// A Report written without the Agent having chosen a language (the user chose
// "Write report now", or a limit was reached) is in this language.
export const FALLBACK_REPORT_LANGUAGE = 'en';

// How long each operation may take before it fails (ADR 0012).
export const TIMEOUTS = {
  decisionMs: 60_000, // the Agent choosing an Action: the Run fails with `agent_timeout`
  // A search: opening the results page in a tab (at most `tabMs`) and reading it,
  // with a margin for the tab opening. The Step fails with `search_unavailable`.
  searchMs: 20_000,
  pageMs: 10_000, // fetching a page: the request is cancelled and the Step fails with `page_timeout`
  tabMs: 15_000, // rendering a page in a tab (ticket 16): the Step fails with `page_timeout`
  reportSilenceMs: 30_000, // the Report stream sending no text or thinking progress: the Run fails with `agent_timeout`
} as const;

// The whole of reading a page: the fetch, then a tab if the fetch found too little.
// A margin covers the parsing and the tab opening, which have no timer of their own.
export const PAGE_STEP_MS = TIMEOUTS.pageMs + TIMEOUTS.tabMs + 5_000;

// Fetched text shorter than this looks like an empty client-rendered shell, so
// the page is rendered in a tab instead (ADR 0002).
export const MIN_PAGE_CHARS = 500;

// Rate limits are retried this many times, waiting longer each time and at
// least as long as the service asked, before the Run fails (ADR 0012).
export const MAX_RATE_LIMIT_RETRIES = 3;
export const RATE_LIMIT_BACKOFF_MS = 2_000; // doubled for each retry: 2s, 4s, 8s

// A Run that has this many failed Steps in a row stops with `repeated_step_failures`.
export const MAX_FAILED_STEPS_IN_A_ROW = 3;

// How long a Step may run before the panel says it is taking longer than usual.
export const SLOW_STEP_MS = 20_000;

// How much of the latest page's text the Agent is shown when it decides: a
// safety limit, not a summary (ADR 0005). Longer pages are cut here.
export const AGENT_PAGE_CHARS = 40_000;

// How much of each Source's text the Agent is given to write the Report from.
export const REPORT_EXCERPT_CHARS = 4_000;

// How long writing the Report usually takes at most, per Agent. Past it, the
// panel says it is still writing and offers Cancel (ADR 0013). A large model
// writes much more slowly than a small one, so each has its own. The own-key
// values are starting points, to be tuned against real Runs. The Mock writes
// for about 8s, so its message shows in a demo.
export const SLOW_WRITING_MS = {
  mock: 4_000,
  'claude-haiku-5-5': 45_000,
  'claude-sonnet-5-5': 90_000,
  'claude-opus-5-5': 150_000,
} as const satisfies Record<'mock' | Model, number>;

export function slowWritingMs(agent: RunAgent): number {
  return agent.mode === 'mock' ? SLOW_WRITING_MS.mock : SLOW_WRITING_MS[agent.model];
}

// How each limit is named in text shown to the user.
export const LIMIT_NAMES: Record<LimitKind, string> = {
  steps: 'step limit',
  pages: 'page limit',
  time: 'time limit',
};
