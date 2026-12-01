import type { Run } from '../shared/run';

// The Run lifecycle as one pure function (ADR 0008). It only changes a Run's
// status and the fields that belong to it; Steps are added by the engine.
// This is the minimal `running → writing → done` path; ticket 03 completes it.

export type RunEvent =
  { type: 'finish'; language: string } | { type: 'reportComplete'; report: string };

export type Transition = { accepted: true; run: Run } | { accepted: false; reason: string };

export function transition(run: Run, event: RunEvent): Transition {
  const reject = (): Transition => ({
    accepted: false,
    reason: `${event.type} is not allowed while the Run is ${run.status}`,
  });

  switch (run.status) {
    case 'running':
      if (event.type !== 'finish') return reject();
      return {
        accepted: true,
        run: { ...run, status: 'writing', language: event.language },
      };
    case 'writing':
      if (event.type !== 'reportComplete') return reject();
      return {
        accepted: true,
        run: { ...run, status: 'done', report: event.report },
      };
    case 'done':
      return reject();
    default:
      return assertNever(run);
  }
}

function assertNever(value: never): never {
  throw new Error(`Unhandled Run status: ${JSON.stringify(value)}`);
}
