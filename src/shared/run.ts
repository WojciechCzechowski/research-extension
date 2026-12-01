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

// Why a Step's Action could not be carried out. The Run continues and the
// Agent is shown the failure (SPEC.md, "Failures, timeouts and retries").
export const stepFailureCodes = [
  'page_blocked',
  'page_timeout',
  'extraction_empty',
  'url_not_allowed',
  'search_unavailable',
] as const;
const stepFailureSchema = z.object({ code: z.enum(stepFailureCodes) });
export type StepFailure = z.infer<typeof stepFailureSchema>;
export type StepFailureCode = StepFailure['code'];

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
  z.object({
    status: z.literal('failed'),
    action: actionSchema,
    startedAt: z.number(),
    finishedAt: z.number(),
    failure: stepFailureSchema,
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

// Which limit ended the research, when one did (ADR 0008). The Report says so.
export const limitKinds = ['steps', 'pages', 'time'] as const;
const limitKindSchema = z.enum(limitKinds);
export type LimitKind = z.infer<typeof limitKindSchema>;

// Which phase a Run was in when it stopped, so that resuming returns to it
// (ADR 0008). A Run stopped while writing keeps the Report's language.
const stoppedInSchema = z.discriminatedUnion('phase', [
  z.object({ phase: z.literal('running') }),
  z.object({
    phase: z.literal('writing'),
    language: z.string(),
    stoppedAtLimit: limitKindSchema.optional(),
  }),
]);
export type StoppedIn = z.infer<typeof stoppedInSchema>;

const runErrorSchema = z.object({
  code: z.string(),
  retryable: z.boolean(),
});
export type RunError = z.infer<typeof runErrorSchema>;

// The lifecycle states (ADR 0008).
export const runSchema = z.discriminatedUnion('status', [
  z.object({ ...runBase, status: z.literal('running') }),
  // `report` is the part of the Report written so far.
  z.object({
    ...runBase,
    status: z.literal('writing'),
    language: z.string(),
    report: z.string(),
    stoppedAtLimit: limitKindSchema.optional(),
  }),
  z.object({
    ...runBase,
    status: z.literal('done'),
    language: z.string(),
    report: z.string(),
    stoppedAtLimit: limitKindSchema.optional(),
  }),
  z.object({ ...runBase, status: z.literal('cancelled') }),
  z.object({
    ...runBase,
    status: z.literal('failed'),
    stoppedIn: stoppedInSchema,
    error: runErrorSchema,
  }),
  z.object({
    ...runBase,
    status: z.literal('interrupted'),
    stoppedIn: stoppedInSchema,
  }),
  z.object({
    ...runBase,
    status: z.literal('paused'),
    stoppedIn: stoppedInSchema,
  }),
]);
export type Run = z.infer<typeof runSchema>;
export type RunStatus = Run['status'];
export type RunOf<Status extends RunStatus> = Extract<Run, { status: Status }>;

// A Run that is still working, or will carry on by itself (`paused`). Only one
// Run can be active at a time (ADR 0008).
export function isActive(run: Run): boolean {
  return run.status === 'running' || run.status === 'writing' || run.status === 'paused';
}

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
