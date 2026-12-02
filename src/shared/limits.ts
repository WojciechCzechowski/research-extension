import type { LimitKind } from './run';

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

// How long a Step may run before the panel says it is taking longer than usual.
export const SLOW_STEP_MS = 20_000;

// How much of each Source's text the Agent is given to write the Report from.
export const REPORT_EXCERPT_CHARS = 4_000;

// While the Report streams, it is saved at most this often (ADR 0007).
export const REPORT_SAVE_INTERVAL_MS = 150;

// How each limit is named in text shown to the user.
export const LIMIT_NAMES: Record<LimitKind, string> = {
  steps: 'step limit',
  pages: 'page limit',
  time: 'time limit',
};
