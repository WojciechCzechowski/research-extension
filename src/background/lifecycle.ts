import type { LimitKind, Run, RunError, RunOf, StoppedIn } from '../shared/run';

// The Run lifecycle as one pure function (ADR 0008). It only changes a Run's
// status and the fields that belong to it; Steps are added by the engine.
// The Report is added once, complete, by `reportComplete` (ADR 0013). Each
// time writing starts, `writingStartedAt` is set to the event's time: writing
// a Report always starts from the beginning.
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
  | { type: 'finish'; language: string; at: number; stoppedAtLimit?: LimitKind }
  | { type: 'reportComplete'; report: string }
  | { type: 'cancel' }
  | { type: 'fail'; error: RunError }
  | { type: 'interrupt' }
  | { type: 'goOffline' }
  | { type: 'backOnline'; at: number }
  | { type: 'resume'; at: number };

export type Transition = { accepted: true; run: Run } | { accepted: false; reason: string };

export function transition(run: Run, event: RunEvent): Transition {
  const accept = (next: Run): Transition => ({ accepted: true, run: next });
  const reject = (): Transition => ({
    accepted: false,
    reason: `${event.type} is not allowed while the Run is ${run.status}`,
  });

  switch (run.status) {
    case 'running':
    case 'writing':
      switch (event.type) {
        case 'finish':
          return run.status === 'running'
            ? accept({
                ...commonFields(run),
                status: 'writing',
                language: event.language,
                writingStartedAt: event.at,
                ...limitField(event.stoppedAtLimit),
              })
            : reject();
        case 'reportComplete':
          return run.status === 'writing'
            ? accept({
                ...commonFields(run),
                status: 'done',
                language: run.language,
                report: event.report,
                ...limitField(run.stoppedAtLimit),
              })
            : reject();
        case 'cancel':
          return accept({ ...commonFields(run), status: 'cancelled' });
        case 'fail':
          return accept({
            ...commonFields(run),
            status: 'failed',
            stoppedIn: phaseOf(run),
            error: event.error,
          });
        case 'interrupt':
          return accept({
            ...commonFields(run),
            status: 'interrupted',
            stoppedIn: phaseOf(run),
          });
        case 'goOffline':
          return accept({
            ...commonFields(run),
            status: 'paused',
            stoppedIn: phaseOf(run),
          });
        default:
          return reject();
      }
    case 'paused':
      switch (event.type) {
        case 'backOnline':
          return accept(backInPhase(run, event.at));
        case 'cancel':
          return accept({ ...commonFields(run), status: 'cancelled' });
        default:
          return reject();
      }
    case 'interrupted':
      return event.type === 'resume' ? accept(backInPhase(run, event.at)) : reject();
    case 'failed':
      return event.type === 'resume' && run.error.retryable
        ? accept(backInPhase(run, event.at))
        : reject();
    case 'done':
    case 'cancelled':
      return reject();
    default:
      return assertNever(run);
  }
}

// The fields every state has; the rest belong to the state being left or entered.
function commonFields(run: Run) {
  const { schemaVersion, id, question, createdAt, agent, steps } = run;
  return { schemaVersion, id, question, createdAt, agent, steps };
}

function phaseOf(run: RunOf<'running' | 'writing'>): StoppedIn {
  return run.status === 'running'
    ? { phase: 'running' }
    : {
        phase: 'writing',
        language: run.language,
        writingStartedAt: run.writingStartedAt,
        ...limitField(run.stoppedAtLimit),
      };
}

function backInPhase(run: RunOf<'paused' | 'interrupted' | 'failed'>, at: number): Run {
  return run.stoppedIn.phase === 'running'
    ? { ...commonFields(run), status: 'running' }
    : {
        ...commonFields(run),
        status: 'writing',
        language: run.stoppedIn.language,
        writingStartedAt: at,
        ...limitField(run.stoppedIn.stoppedAtLimit),
      };
}

function limitField(stoppedAtLimit: LimitKind | undefined) {
  return stoppedAtLimit ? { stoppedAtLimit } : {};
}

function assertNever(value: never): never {
  throw new Error(`Unhandled Run status: ${JSON.stringify(value)}`);
}
