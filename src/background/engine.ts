import type { Action } from '../shared/contract';
import { REPORT_SAVE_INTERVAL_MS } from '../shared/limits';
import { RUN_SCHEMA_VERSION, type Run, type Step, type StepResult } from '../shared/run';
import { WebFailure, type Agent, type Clock, type Network, type Store, type Web } from './interfaces';
import { type RunEvent, transition } from './lifecycle';
import { reportBriefOf } from './reportBrief';

export type RunEngineDeps = {
  agent: Agent;
  web: Web;
  store: Store;
  clock: Clock;
  network: Network;
};

// Runs the agent loop and is the only writer of Runs (ADR 0001, ADR 0007).
// It asks the Agent for one Action at a time, carries it out, saves the Step,
// and, once the Agent calls `finish`, has the Agent write the Report.
export type RunEngine = ReturnType<typeof createRunEngine>;

export function createRunEngine({ agent, web, store, clock }: RunEngineDeps) {
  async function carryOut(action: Action): Promise<StepResult> {
    switch (action.name) {
      case 'search':
        return { type: 'search', results: await web.search(action.query) };
      case 'open_page':
        return { type: 'page', ...(await web.readPage(action.url)) };
      case 'finish':
        return { type: 'finish' };
    }
  }

  function transitionOrThrow(run: Run, event: RunEvent): Run {
    const next = transition(run, event);
    if (!next.accepted) throw new Error(next.reason);
    return next.run;
  }

  async function research(run: Run): Promise<Run> {
    while (run.status === 'running') {
      const action = await agent.decide(run);

      // Saved as pending before it runs, so a restart can run it again (ADR 0006).
      const pending: Step = {
        status: 'pending',
        action,
        startedAt: clock.now(),
      };
      run = { ...run, steps: [...run.steps, pending] };
      await store.saveRun(run);

      // A failed Step is recorded and the Run carries on; the Agent sees it.
      let finished: Step;
      try {
        const result = await carryOut(action);
        finished = { ...pending, status: 'done', finishedAt: clock.now(), result };
      } catch (error) {
        if (!(error instanceof WebFailure)) throw error;
        finished = {
          ...pending,
          status: 'failed',
          finishedAt: clock.now(),
          failure: { code: error.code },
        };
      }
      run = { ...run, steps: [...run.steps.slice(0, -1), finished] };

      if (action.name === 'finish')
        run = transitionOrThrow(run, {
          type: 'finish',
          language: action.language,
        });
      await store.saveRun(run);
    }
    return run;
  }

  // Saves the Report as it streams, at most every REPORT_SAVE_INTERVAL_MS, so
  // the UI can show it as it is written without a save per chunk (ADR 0007).
  // Text that arrives within the interval is saved once it is over, even if
  // the stream has stalled. Saves are queued, so a draft can never land after
  // the finished Run.
  async function writeReport(run: Run): Promise<Run> {
    if (run.status !== 'writing')
      throw new Error(`Cannot write the Report while the Run is ${run.status}`);
    let draft = run;
    let lastSavedAt = -Infinity;
    let finished = false;
    let laterSaveScheduled = false;
    let saves = Promise.resolve();
    const enqueueSave = (next: Run) => {
      saves = saves.then(() => store.saveRun(next));
      return saves;
    };
    const saveDraft = () => {
      lastSavedAt = clock.now();
      return enqueueSave(draft);
    };

    try {
      for await (const chunk of agent.writeReport(reportBriefOf(run))) {
        draft = { ...draft, report: draft.report + chunk };
        const wait = lastSavedAt + REPORT_SAVE_INTERVAL_MS - clock.now();
        if (wait <= 0) {
          await saveDraft();
        } else if (!laterSaveScheduled) {
          laterSaveScheduled = true;
          void clock.sleep(wait).then(() => {
            laterSaveScheduled = false;
            // Skipped if a save has happened since, or writing has ended.
            if (finished || clock.now() - lastSavedAt < REPORT_SAVE_INTERVAL_MS) return;
            saveDraft().catch((error: unknown) => console.error('Could not save the Report', error));
          });
        }
      }
    } finally {
      finished = true;
    }
    const done = transitionOrThrow(draft, { type: 'reportComplete', report: draft.report });
    await enqueueSave(done);
    return done;
  }

  // Resuming an `interrupted` or retryable `failed` Run must also check for an
  // active Run (ticket 09). Set while a Run is being started, so two starts in the same moment cannot
  // both pass the check before either has saved its Run.
  let starting = false;

  async function addNewRun(question: string): Promise<Run> {
    const alreadyActive = new Error(
      'A Run is already active; only one Run can be active at a time',
    );
    if (starting) throw alreadyActive;
    starting = true;
    try {
      if (await store.getActiveRun()) throw alreadyActive;
      const run: Run = {
        schemaVersion: RUN_SCHEMA_VERSION,
        id: crypto.randomUUID(),
        question,
        createdAt: clock.now(),
        status: 'running',
        steps: [],
      };
      await store.addRun(run);
      return run;
    } finally {
      starting = false;
    }
  }

  return {
    // Starts a Run and carries it through to its Report. Resolves with the
    // Run's id once the Run has finished. Rejects if another Run is active.
    async startRun(question: string): Promise<string> {
      let run = await addNewRun(question);
      run = await research(run);
      await writeReport(run);
      return run.id;
    },
  };
}
