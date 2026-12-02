import { isRunIndex, RUN_INDEX_KEY, runKey, runSchema, type Run } from './run';

// One line of the history list. A Run that fails validation on read (bad
// shape or old schemaVersion) is still listed, as `damaged`, so one bad record
// never hides the others (SPEC.md, "History").
export type HistoryEntry =
  | { id: string; damaged: false; run: Run }
  | { id: string; damaged: true };

// Builds the list from the stored items, newest first. The index is oldest first.
export function historyOf(items: Record<string, unknown>): HistoryEntry[] {
  const index = items[RUN_INDEX_KEY];
  return (isRunIndex(index) ? index : []).toReversed().map((id): HistoryEntry => {
    const parsed = runSchema.safeParse(items[runKey(id)]);
    return parsed.success ? { id, damaged: false, run: parsed.data } : { id, damaged: true };
  });
}
