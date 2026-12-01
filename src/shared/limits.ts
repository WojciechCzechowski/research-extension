// The limits a Run works within. Fixed for now; ticket 06 enforces them and
// ticket 13 lets the user change them.
export const DEFAULT_LIMITS = { maxSteps: 20, maxPages: 8 } as const;

// How long a Step may run before the panel says it is taking longer than usual.
export const SLOW_STEP_MS = 20_000;
