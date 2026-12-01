import type { Run, RunError, StoppedIn } from '../shared/run';

// The Run lifecycle as one pure function (ADR 0008). It only changes a Run's
// status and the fields that belong to it; Steps are added by the engine.
//
// | From                    | Event               | To                  |
// |-------------------------|---------------------|---------------------|
// | running                 | finish              | writing             |
// | writing                 | reportComplete      | done                |
// | running, writing, paused| cancel              | cancelled           |
// | running, writing        | fail                | failed              |
// | running, writing        | interrupt           | interrupted         |
// | running, writing        | goOffline           | paused              |
// | paused                  | backOnline          | phase it was in     |
// | interrupted             | resume              | phase it was in     |
// | failed (retryable)      | resume              | phase it was in     |
//
// `finish` covers the Agent calling `finish`, a limit being reached and
// "Write report now". Any other pair is rejected. Starting a Run is not a
// transition: the engine creates it as `running`.

export type RunEvent =
  | { type: 'finish'; language: string }
  | { type: 'reportComplete'; report: string }
  | { type: 'cancel' }
  | { type: 'fail'; error: RunError }
  | { type: 'interrupt' }
  | { type: 'goOffline' }
  | { type: 'backOnline' }
  | { type: 'resume' };

export type Transition = { accepted: true; run: Run } | { accepted: false; reason: string };

type RunOf<Status extends Run['status']> = Extract<Run, { status: Status }>;

export function transition(run: Run, event: RunEvent): Transition {
  const accept = (next: Run): Transition => ({ accepted: true, run: next });
  const reject = (): Transition => ({
    accepted: false,
    reason: `${event.type} is not allowed while the Run is ${run.status}`,
  });

  switch (run.status) {
    case 'running':
      switch (event.type) {
        case 'finish':
          return accept({
            ...shared(run),
            status: 'writing',
            language: event.language,
          });
        case 'cancel':
          return accept({ ...shared(run), status: 'cancelled' });
        case 'fail':
          return accept({
            ...shared(run),
            status: 'failed',
            stoppedIn: stoppedIn(run),
            error: event.error,
          });
        case 'interrupt':
          return accept({
            ...shared(run),
            status: 'interrupted',
            stoppedIn: stoppedIn(run),
          });
        case 'goOffline':
          return accept({
            ...shared(run),
            status: 'paused',
            stoppedIn: stoppedIn(run),
          });
        default:
          return reject();
      }
    case 'writing':
      switch (event.type) {
        case 'reportComplete':
          return accept({
            ...shared(run),
            status: 'done',
            language: run.language,
            report: event.report,
          });
        case 'cancel':
          return accept({ ...shared(run), status: 'cancelled' });
        case 'fail':
          return accept({
            ...shared(run),
            status: 'failed',
            stoppedIn: stoppedIn(run),
            error: event.error,
          });
        case 'interrupt':
          return accept({
            ...shared(run),
            status: 'interrupted',
            stoppedIn: stoppedIn(run),
          });
        case 'goOffline':
          return accept({
            ...shared(run),
            status: 'paused',
            stoppedIn: stoppedIn(run),
          });
        default:
          return reject();
      }
    case 'paused':
      switch (event.type) {
        case 'backOnline':
          return accept(backInPhase(run));
        case 'cancel':
          return accept({ ...shared(run), status: 'cancelled' });
        default:
          return reject();
      }
    case 'interrupted':
      return event.type === 'resume' ? accept(backInPhase(run)) : reject();
    case 'failed':
      return event.type === 'resume' && run.error.retryable ? accept(backInPhase(run)) : reject();
    case 'done':
    case 'cancelled':
      return reject();
    default:
      return assertNever(run);
  }
}

// The fields every state has; the rest belong to the state being left or entered.
function shared(run: Run) {
  const { schemaVersion, id, question, createdAt, steps } = run;
  return { schemaVersion, id, question, createdAt, steps };
}

function stoppedIn(run: RunOf<'running' | 'writing'>): StoppedIn {
  return run.status === 'running'
    ? { phase: 'running' }
    : { phase: 'writing', language: run.language };
}

function backInPhase(run: RunOf<'paused' | 'interrupted' | 'failed'>): Run {
  return run.stoppedIn.phase === 'running'
    ? { ...shared(run), status: 'running' }
    : { ...shared(run), status: 'writing', language: run.stoppedIn.language };
}

function assertNever(value: never): never {
  throw new Error(`Unhandled Run status: ${JSON.stringify(value)}`);
}
