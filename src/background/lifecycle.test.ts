import { describe, expect, it } from 'vitest';
import { RUN_SCHEMA_VERSION, type Run, type RunStatus } from '../shared/run';
import { type RunEvent, transition } from './lifecycle';

// One row per transition in SPEC.md's lifecycle table, then the rejected ones.

const base = {
  schemaVersion: RUN_SCHEMA_VERSION,
  id: 'r1',
  question: 'q',
  createdAt: 0,
  steps: [],
};
const stoppedInRunning = { phase: 'running' } as const;
const stoppedInWriting = { phase: 'writing', language: 'en' } as const;
const retryable = { code: 'rate_limited', retryable: true };
const fatal = { code: 'invalid_api_key', retryable: false };

const running: Run = { ...base, status: 'running' };
const writing: Run = { ...base, status: 'writing', language: 'en' };
const done: Run = {
  ...base,
  status: 'done',
  language: 'en',
  report: 'The report',
};
const cancelled: Run = { ...base, status: 'cancelled' };

const failedIn = (
  stoppedIn: typeof stoppedInRunning | typeof stoppedInWriting,
  error = retryable,
): Run => ({
  ...base,
  status: 'failed',
  stoppedIn,
  error,
});
const interruptedIn = (stoppedIn: typeof stoppedInRunning | typeof stoppedInWriting): Run => ({
  ...base,
  status: 'interrupted',
  stoppedIn,
});
const pausedIn = (stoppedIn: typeof stoppedInRunning | typeof stoppedInWriting): Run => ({
  ...base,
  status: 'paused',
  stoppedIn,
});

const finish: RunEvent = { type: 'finish', language: 'en' };
const reportComplete: RunEvent = {
  type: 'reportComplete',
  report: 'The report',
};
const cancel: RunEvent = { type: 'cancel' };
const fail = (error = retryable): RunEvent => ({ type: 'fail', error });
const interrupt: RunEvent = { type: 'interrupt' };
const goOffline: RunEvent = { type: 'goOffline' };
const backOnline: RunEvent = { type: 'backOnline' };
const resume: RunEvent = { type: 'resume' };

describe('Run lifecycle', () => {
  it.each<[string, Run, RunEvent, Run]>([
    ['running --finish--> writing', running, finish, writing],
    ['writing --reportComplete--> done', writing, reportComplete, done],

    ['running --cancel--> cancelled', running, cancel, cancelled],
    ['writing --cancel--> cancelled', writing, cancel, cancelled],
    ['paused --cancel--> cancelled', pausedIn(stoppedInRunning), cancel, cancelled],

    ['running --fail--> failed', running, fail(), failedIn(stoppedInRunning)],
    [
      'writing --fail--> failed (non-retryable)',
      writing,
      fail(fatal),
      failedIn(stoppedInWriting, fatal),
    ],

    ['running --interrupt--> interrupted', running, interrupt, interruptedIn(stoppedInRunning)],
    ['writing --interrupt--> interrupted', writing, interrupt, interruptedIn(stoppedInWriting)],

    ['running --goOffline--> paused', running, goOffline, pausedIn(stoppedInRunning)],
    ['writing --goOffline--> paused', writing, goOffline, pausedIn(stoppedInWriting)],

    ['paused(running) --backOnline--> running', pausedIn(stoppedInRunning), backOnline, running],
    ['paused(writing) --backOnline--> writing', pausedIn(stoppedInWriting), backOnline, writing],
    ['interrupted(running) --resume--> running', interruptedIn(stoppedInRunning), resume, running],
    ['interrupted(writing) --resume--> writing', interruptedIn(stoppedInWriting), resume, writing],
    ['failed(running, retryable) --resume--> running', failedIn(stoppedInRunning), resume, running],
    ['failed(writing, retryable) --resume--> writing', failedIn(stoppedInWriting), resume, writing],
  ])('%s', (_, from, event, to) => {
    expect(transition(from, event)).toEqual({ accepted: true, run: to });
  });

  it.each<[string, Run, RunEvent]>([
    ['finish while writing', writing, finish],
    ['reportComplete while running', running, reportComplete],
    ['resume while running', running, resume],
    ['resume while paused (it continues on its own)', pausedIn(stoppedInRunning), resume],
    ['backOnline while running', running, backOnline],

    ['resume from done', done, resume],
    ['cancel from done', done, cancel],
    ['fail from done', done, fail()],
    ['interrupt from done', done, interrupt],
    ['goOffline from done', done, goOffline],

    ['resume from cancelled', cancelled, resume],
    ['cancel from cancelled', cancelled, cancel],

    ['resume from non-retryable failed', failedIn(stoppedInRunning, fatal), resume],
    ['cancel from failed', failedIn(stoppedInRunning), cancel],
    ['backOnline from failed', failedIn(stoppedInRunning), backOnline],

    ['cancel from interrupted', interruptedIn(stoppedInRunning), cancel],
    ['backOnline from interrupted', interruptedIn(stoppedInRunning), backOnline],
    ['goOffline while already paused', pausedIn(stoppedInRunning), goOffline],
    ['interrupt while paused', pausedIn(stoppedInRunning), interrupt],
  ])('rejects %s', (_, from, event) => {
    expect(transition(from, event)).toMatchObject({ accepted: false });
  });

  it('names the state and event in a rejection', () => {
    expect(transition(done, resume)).toEqual({
      accepted: false,
      reason: 'resume is not allowed while the Run is done',
    });
  });

  it('knows every state', () => {
    // Keeps this file honest: adding a state to RunStatus fails type-checking here.
    const covered: Record<RunStatus, true> = {
      running: true,
      writing: true,
      done: true,
      cancelled: true,
      failed: true,
      interrupted: true,
      paused: true,
    };
    expect(Object.keys(covered)).toHaveLength(7);
  });
});
