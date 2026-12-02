import { z } from 'zod';
import { actionSchema } from './contract';
import { mockScenarios, models } from './settings';

// The saved shape of a Run (ADR 0007). The service worker writes it; the UI
// only reads it. Every Run carries a schemaVersion and is validated on read.

// Version 2 (ADR 0013) added `agent` and `writingStartedAt` and dropped the
// Report written so far. Runs from earlier builds are not migrated: they fail
// validation and are listed as damaged.
export const RUN_SCHEMA_VERSION = 2 as const;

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

// The Agent a Run was started with: the Mock scenario, or the model in own-key
// mode. Set at Start, so the panel knows how long writing usually takes (ADR 0013).
const runAgentSchema = z.discriminatedUnion('mode', [
  z.object({ mode: z.literal('mock'), scenario: z.enum(mockScenarios) }),
  z.object({ mode: z.literal('byok'), model: z.enum(models) }),
]);
export type RunAgent = z.infer<typeof runAgentSchema>;

const runBase = {
  schemaVersion: z.literal(RUN_SCHEMA_VERSION),
  id: z.string(),
  question: z.string(),
  createdAt: z.number(),
  agent: runAgentSchema,
  steps: z.array(stepSchema),
};

// Which limit ended the research, when one did (ADR 0008). The Report says so.
export const limitKinds = ['steps', 'pages', 'time'] as const;
const limitKindSchema = z.enum(limitKinds);
export type LimitKind = z.infer<typeof limitKindSchema>;

// Which phase a Run was in when it stopped, so that resuming returns to it
// (ADR 0008). A Run stopped while writing keeps the Report's language and
// when writing started; writing starts again, from the beginning, on resume.
const stoppedInSchema = z.discriminatedUnion('phase', [
  z.object({ phase: z.literal('running') }),
  z.object({
    phase: z.literal('writing'),
    language: z.string(),
    writingStartedAt: z.number(),
    stoppedAtLimit: limitKindSchema.optional(),
  }),
]);
export type StoppedIn = z.infer<typeof stoppedInSchema>;

// Why a Run failed (SPEC.md, "Failures, timeouts and retries"). A retryable
// failure may go away if the Run is resumed; the others will not.
export const runFailureCodes = [
  'rate_limited',
  'agent_timeout',
  'connection_error',
  'repeated_step_failures',
  'invalid_agent_reply',
  'auth_failed',
  'refused',
  'request_rejected',
] as const;
const runFailureCodeSchema = z.enum(runFailureCodes);
export type RunFailureCode = z.infer<typeof runFailureCodeSchema>;

const RETRYABLE: ReadonlySet<RunFailureCode> = new Set([
  'rate_limited',
  'agent_timeout',
  'connection_error',
  'repeated_step_failures',
]);

export function isRetryable(code: RunFailureCode): boolean {
  return RETRYABLE.has(code);
}

const runErrorSchema = z.object({
  code: runFailureCodeSchema,
  retryable: z.boolean(),
});
export type RunError = z.infer<typeof runErrorSchema>;

export function runError(code: RunFailureCode): RunError {
  return { code, retryable: isRetryable(code) };
}

// Set while the engine waits to ask the Agent again after a rate limit
// (ADR 0012). Saved, so the wait is shown and a restarted service worker
// carries on counting. `attempt` is the retry being waited for, from 1.
const retrySchema = z.object({
  code: z.literal('rate_limited'),
  attempt: z.number(),
  delayMs: z.number(),
  retryAt: z.number(),
});
export type Retry = z.infer<typeof retrySchema>;

// The lifecycle states (ADR 0008).
export const runSchema = z.discriminatedUnion('status', [
  z.object({ ...runBase, status: z.literal('running'), retry: retrySchema.optional() }),
  // No Report until `done`: it is saved once, complete (ADR 0013).
  z.object({
    ...runBase,
    status: z.literal('writing'),
    language: z.string(),
    writingStartedAt: z.number(),
    stoppedAtLimit: limitKindSchema.optional(),
    retry: retrySchema.optional(),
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
