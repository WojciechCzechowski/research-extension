import { z } from 'zod';
import { actionSchema } from './contract';

// The saved shape of a Run (ADR 0007). The service worker writes it; the UI
// only reads it. Every Run carries a schemaVersion and is validated on read.

export const RUN_SCHEMA_VERSION = 1 as const;

export const searchResultSchema = z.object({
  title: z.string(),
  url: z.url(),
  snippet: z.string(),
});
export type SearchResult = z.infer<typeof searchResultSchema>;

export const pageSchema = z.object({ title: z.string(), text: z.string() });
export type Page = z.infer<typeof pageSchema>;

const stepResultSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('search'), results: z.array(searchResultSchema) }),
  pageSchema.extend({ type: z.literal('page') }),
  z.object({ type: z.literal('finish') }),
]);
export type StepResult = z.infer<typeof stepResultSchema>;

// A Step is saved as `pending` before its Action is carried out (ADR 0006).
const stepSchema = z.discriminatedUnion('status', [
  z.object({
    status: z.literal('pending'),
    action: actionSchema,
    startedAt: z.number(),
  }),
  z.object({
    status: z.literal('done'),
    action: actionSchema,
    startedAt: z.number(),
    finishedAt: z.number(),
    result: stepResultSchema,
  }),
]);
export type Step = z.infer<typeof stepSchema>;

const runBase = {
  schemaVersion: z.literal(RUN_SCHEMA_VERSION),
  id: z.string(),
  question: z.string(),
  createdAt: z.number(),
  steps: z.array(stepSchema),
};

// The lifecycle states (ADR 0008). Ticket 03 adds the rest.
export const runSchema = z.discriminatedUnion('status', [
  z.object({ ...runBase, status: z.literal('running') }),
  z.object({ ...runBase, status: z.literal('writing'), language: z.string() }),
  z.object({
    ...runBase,
    status: z.literal('done'),
    language: z.string(),
    report: z.string(),
  }),
]);
export type Run = z.infer<typeof runSchema>;
export type RunStatus = Run['status'];

// The page a Step read, once it has been read.
export function pageOf(step: Step): Page | undefined {
  return step.status === 'done' && step.result.type === 'page' ? step.result : undefined;
}

export function isRun(value: unknown): value is Run {
  return runSchema.safeParse(value).success;
}

// Storage layout: one key per Run plus an index of Run ids, oldest first.
export const RUN_INDEX_KEY = 'runIndex';
export const runKey = (id: string) => `run:${id}`;

export const runIndexSchema = z.array(z.string());
export type RunIndex = z.infer<typeof runIndexSchema>;

export function isRunIndex(value: unknown): value is RunIndex {
  return runIndexSchema.safeParse(value).success;
}
