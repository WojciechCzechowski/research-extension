import type { Action } from '../shared/contract';
import {
  DEFAULT_LIMITS,
  FALLBACK_REPORT_LANGUAGE,
  REPORT_SAVE_INTERVAL_MS,
  type Limits,
} from '../shared/limits';
import {
  RUN_SCHEMA_VERSION,
  type LimitKind,
  type Run,
  type Step,
  type StepFailureCode,
  type StepResult,
} from '../shared/run';
import { isDiscoveredUrl } from './discoveredUrls';
import {
  InvalidAgentReply,
  WebFailure,
  type Agent,
  type Clock,
  type Network,
  type Store,
  type Web,
} from './interfaces';
import { type RunEvent, transition } from './lifecycle';
import { reportBriefOf } from './reportBrief';

// One decision is asked for again once after an invalid reply (SPEC.md, "Agent").
const MAX_DECISION_ATTEMPTS = 2;

type PendingStep = Extract<Step, { status: 'pending' }>;

export type RunEngineDeps = {
  agent: Agent;
  web: Web;
  store: Store;
  clock: Clock;
  network: Network;
  // The limits the user has set, read when research begins or continues.
  limits?: Limits | (() => Promise<Limits>);
};

// Runs the agent loop and is the only writer of Runs (ADR 0001, ADR 0007).
// It asks the Agent for one Action at a time, carries it out, saves the Step,
// and, once the Agent calls `finish`, has the Agent write the Report.
export type RunEngine = ReturnType<typeof createRunEngine>;

// What the user asked for while a Run is being worked on. The promises settle
// once they have, so a wait on the Agent can give way to the request.
type Interruption = 'writeNow' | 'cancel';
type InFlight = {
  requested: Interruption | undefined;
  stopped: Promise<Interruption>; // either request: ends the research
  cancelled: Promise<'cancelled'>; // Cancel only: also ends a Report in progress
  request(interruption: Interruption): void;
};

function newInFlight(): InFlight {
  let stop!: (interruption: Interruption) => void;
  let cancel!: (value: 'cancelled') => void;
  const inFlight: InFlight = {
    requested: undefined,
    stopped: new Promise((resolve) => (stop = resolve)),
    cancelled: new Promise((resolve) => (cancel = resolve)),
    request(interruption) {
      if (interruption === 'cancel') cancel('cancelled');
      if (inFlight.requested === 'cancel') return;
      if (inFlight.requested && interruption === 'writeNow') return;
      inFlight.requested = interruption;
      stop(interruption);
    },
  };
  return inFlight;
}

export function createRunEngine({
  agent,
  web,
  store,
  clock,
  limits: limitsSource = DEFAULT_LIMITS,
}: RunEngineDeps) {
  // The Run this engine is working on, if any. Only one Run is active at a time.
  let inFlight: InFlight | undefined;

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

  // A failed Step is recorded and the Run carries on; the Agent sees it.
  async function carryOutStep(run: Run, pending: PendingStep): Promise<Step> {
    const failed = (code: StepFailureCode): Step => ({
      ...pending,
      status: 'failed',
      finishedAt: clock.now(),
      failure: { code },
    });
    const { action } = pending;
    // Checked before the web is asked, so a URL that isn't a Discovered URL is never fetched (ADR 0003).
    if (action.name === 'open_page' && !isDiscoveredUrl(run, action.url))
      return failed('url_not_allowed');
    try {
      const result = await carryOut(action);
      return { ...pending, status: 'done', finishedAt: clock.now(), result };
    } catch (error) {
      if (!(error instanceof WebFailure)) throw error;
      return failed(error.code);
    }
  }

  function transitionOrThrow(run: Run, event: RunEvent): Run {
    const next = transition(run, event);
    if (!next.accepted) throw new Error(next.reason);
    return next.run;
  }

  // An invalid reply is asked for again once, as a fresh request (ADR 0010),
  // unless the user has stopped the Run meanwhile. Gives `undefined` when the
  // second reply in a row is invalid. It only decides: the caller records the
  // outcome, so a decision that outlives a Cancel can never write to the Run.
  async function decideWithRetry(run: Run, control: InFlight): Promise<Action | undefined> {
    for (let attempt = 1; attempt <= MAX_DECISION_ATTEMPTS; attempt++) {
      try {
        return await agent.decide(run);
      } catch (error) {
        if (!(error instanceof InvalidAgentReply)) throw error;
        if (control.requested) break;
      }
    }
    return undefined;
  }

  function limitReached(run: Run, limits: Limits): LimitKind | undefined {
    if (run.steps.length >= limits.maxSteps) return 'steps';
    const pages = run.steps.filter((step) => step.action.name === 'open_page').length;
    if (pages >= limits.maxPages) return 'pages';
    if (clock.now() - run.createdAt >= limits.maxRunMs) return 'time';
    return undefined;
  }

  // Ends the research early, for "Write report now" or a limit.
  function stopResearching(run: Run, stoppedAtLimit?: LimitKind): Run {
    return transitionOrThrow(run, {
      type: 'finish',
      language: FALLBACK_REPORT_LANGUAGE,
      ...(stoppedAtLimit && { stoppedAtLimit }),
    });
  }

  // Carries out a saved pending Step and records its outcome.
  async function completeStep(run: Run, pending: PendingStep): Promise<Run> {
    const finished = await carryOutStep(run, pending);
    run = { ...run, steps: [...run.steps.slice(0, -1), finished] };
    if (pending.action.name === 'finish')
      run = transitionOrThrow(run, {
        type: 'finish',
        language: pending.action.language,
      });
    await store.saveRun(run);
    return run;
  }

  async function research(run: Run, control: InFlight): Promise<Run> {
    const limits = typeof limitsSource === 'function' ? await limitsSource() : limitsSource;
    // A Step left pending when the service worker stopped is run again: every
    // Action only reads, so this is safe (ADR 0006).
    const last = run.steps.at(-1);
    if (run.status === 'running' && last?.status === 'pending') {
      run = await completeStep(run, last);
      if (control.requested && run.status === 'running') return finishEarly(run, control.requested);
    }
    while (run.status === 'running') {
      const limit = limitReached(run, limits);
      if (limit) {
        run = stopResearching(run, limit);
        await store.saveRun(run);
        break;
      }
      // A decision that is still being made gives way to Cancel or "Write report now".
      const decided = await Promise.race([decideWithRetry(run, control), control.stopped]);
      if (typeof decided === 'string') return finishEarly(run, decided);
      if (!decided) {
        run = transitionOrThrow(run, {
          type: 'fail',
          error: { code: 'invalid_agent_reply', retryable: false },
        });
        await store.saveRun(run);
        return run;
      }
      const action = decided;

      // Saved as pending before it runs, so a restart can run it again (ADR 0006).
      const pending: PendingStep = {
        status: 'pending',
        action,
        startedAt: clock.now(),
      };
      run = { ...run, steps: [...run.steps, pending] };
      await store.saveRun(run);

      run = await completeStep(run, pending);
      if (control.requested && run.status === 'running') return finishEarly(run, control.requested);
    }
    return run;
  }

  // The user's request ended the research: cancel the Run, or write the Report
  // from what has been gathered.
  async function finishEarly(run: Run, interruption: Interruption): Promise<Run> {
    run =
      interruption === 'cancel' ? transitionOrThrow(run, { type: 'cancel' }) : stopResearching(run);
    await store.saveRun(run);
    return run;
  }

  // Saves the Report as it streams, at most every REPORT_SAVE_INTERVAL_MS, so
  // the UI can show it as it is written without a save per chunk (ADR 0007).
  // Text that arrives within the interval is saved once it is over, even if
  // the stream has stalled. Saves are queued, so a draft can never land after
  // the finished Run.
  async function writeReport(run: Run, control: InFlight): Promise<Run> {
    if (run.status !== 'writing')
      throw new Error(`Cannot write the Report while the Run is ${run.status}`);
    // A Report interrupted part way is written again from the start (ADR 0006).
    let draft: Run = { ...run, report: '' };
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

    const chunks = agent.writeReport(reportBriefOf(run))[Symbol.asyncIterator]();
    try {
      for (;;) {
        // Cancel ends a Report in progress; "Write report now" has no more to do.
        const next = await Promise.race([chunks.next(), control.cancelled]);
        if (next === 'cancelled') {
          // The Agent may be stuck waiting, so its stream is closed without waiting for it.
          void Promise.resolve(chunks.return?.()).catch(() => {});
          finished = true;
          const cancelled = transitionOrThrow(draft, { type: 'cancel' });
          await enqueueSave(cancelled);
          return cancelled;
        }
        if (next.done) break;
        const chunk = next.value;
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
            saveDraft().catch((error: unknown) =>
              console.error('Could not save the Report', error),
            );
          });
        }
      }
    } finally {
      finished = true;
    }
    const done = transitionOrThrow(draft, {
      type: 'reportComplete',
      report: draft.report,
    });
    await enqueueSave(done);
    return done;
  }

  // Set while a Run is being started or resumed, so two in the same moment
  // cannot both pass the check for an active Run before either has saved it.
  let starting = false;
  const alreadyActive = () =>
    new Error('A Run is already active; only one Run can be active at a time');

  // Carries the Run this engine has claimed through to its end.
  async function drive(run: Run, control: InFlight): Promise<Run> {
    try {
      run = await research(run, control);
      if (run.status === 'writing') run = await writeReport(run, control);
      return run;
    } finally {
      if (inFlight === control) inFlight = undefined;
    }
  }

  async function addNewRun(question: string): Promise<Run> {
    if (starting || inFlight) throw alreadyActive();
    starting = true;
    try {
      if (await store.getActiveRun()) throw alreadyActive();
      const run: Run = {
        schemaVersion: RUN_SCHEMA_VERSION,
        id: crypto.randomUUID(),
        question,
        createdAt: clock.now(),
        status: 'running',
        steps: [],
      };
      // Set before the Run is saved, so a Cancel or "Write report now" that
      // arrives meanwhile reaches this Run's loop rather than the stored copy.
      inFlight = newInFlight();
      try {
        await store.addRun(run);
      } catch (error) {
        inFlight = undefined;
        throw error;
      }
      return run;
    } finally {
      starting = false;
    }
  }

  return {
    // Whether this engine is starting, resuming or carrying out a Run.
    isWorking(): boolean {
      return starting || inFlight !== undefined;
    },

    // Starts a Run and carries it through to its Report. Resolves with the
    // Run's id once the Run has finished. Rejects if another Run is active.
    async startRun(question: string): Promise<string> {
      const run = await addNewRun(question);
      const control = inFlight;
      if (!control) throw new Error('The Run has no control');
      await drive(run, control);
      return run.id;
    },

    // Continues the active Run after the service worker started again, or when
    // the keep-alive alarm wakes it (ADR 0006). Resolves once the Run has
    // finished. Does nothing if this engine is already working on a Run, or
    // the active Run is not researching or writing (a `paused` Run waits for
    // the network).
    async continueActiveRun(): Promise<void> {
      if (starting || inFlight) return;
      // Claimed before the Store is read, so a Cancel that arrives meanwhile
      // reaches this Run's loop.
      const control = newInFlight();
      inFlight = control;
      let run: Run | undefined;
      try {
        run = await store.getActiveRun();
      } catch (error) {
        inFlight = undefined;
        throw error;
      }
      if (run?.status !== 'running' && run?.status !== 'writing') {
        inFlight = undefined;
        if (run && control.requested === 'cancel')
          await store.saveRun(transitionOrThrow(run, { type: 'cancel' }));
        return;
      }
      await drive(run, control);
    },

    // After a browser restart a Run is not continued without the user: the
    // active Run waits as `interrupted` until it is resumed (ADR 0006).
    async interruptActiveRun(): Promise<void> {
      if (inFlight) return;
      const run = await store.getActiveRun();
      if (run?.status === 'running' || run?.status === 'writing')
        await store.saveRun(transitionOrThrow(run, { type: 'interrupt' }));
    },

    // Resume an `interrupted` or retryable `failed` Run: it returns to the
    // phase it stopped in and is carried through to its end. Rejects if the
    // Run cannot be resumed or another Run is active.
    async resume(runId: string): Promise<void> {
      if (starting || inFlight) throw alreadyActive();
      starting = true;
      let run: Run;
      let control: InFlight;
      try {
        if (await store.getActiveRun()) throw alreadyActive();
        const stopped = await store.getRun(runId);
        if (!stopped) throw new Error(`There is no Run ${runId} to resume`);
        run = transitionOrThrow(stopped, { type: 'resume' });
        control = newInFlight();
        inFlight = control;
        try {
          await store.saveRun(run);
        } catch (error) {
          inFlight = undefined;
          throw error;
        }
      } finally {
        starting = false;
      }
      await drive(run, control);
    },

    // "Write report now": ends the research and writes the Report from what
    // has been gathered. Does nothing unless the Run is still researching.
    async writeNow(): Promise<void> {
      inFlight?.request('writeNow');
    },

    // Cancel (confirmed in the UI): the Run ends without a Report.
    async cancel(): Promise<void> {
      if (inFlight) {
        inFlight.request('cancel');
        return;
      }
      // Not being worked on here, e.g. a Run that is `paused`.
      const run = await store.getActiveRun();
      if (run) await store.saveRun(transitionOrThrow(run, { type: 'cancel' }));
    },
  };
}
