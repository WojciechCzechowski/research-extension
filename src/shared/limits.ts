// The limits a Run works within. Fixed for now; ticket 06 enforces them and
// ticket 13 lets the user change them.
export const DEFAULT_LIMITS = { maxSteps: 20, maxPages: 8 } as const;

// How long a Step may run before the panel says it is taking longer than usual.
export const SLOW_STEP_MS = 20_000;

// How much of each Source's text the Agent is given to write the Report from.
export const REPORT_EXCERPT_CHARS = 4_000;

// While the Report streams, it is saved at most this often (ADR 0007).
export const REPORT_SAVE_INTERVAL_MS = 150;
