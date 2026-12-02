import type { Action } from '../shared/contract';
import {
  DEFAULT_LIMITS,
  FALLBACK_REPORT_LANGUAGE,
  MAX_FAILED_STEPS_IN_A_ROW,
  MAX_RATE_LIMIT_RETRIES,
  RATE_LIMIT_BACKOFF_MS,
  PAGE_STEP_MS,
  TIMEOUTS,
  type Limits,
} from '../shared/limits';
import {
  RUN_SCHEMA_VERSION,
  runError,
  type LimitKind,
  type Run,
  type RunAgent,
  type RunError,
  type RunOf,
  type Step,
  type StepFailureCode,
  type StepResult,
} from '../shared/run';
import { DEFAULT_MOCK_SCENARIO } from '../shared/settings';
import { isDiscoveredUrl } from './discoveredUrls';
import {
  AgentFailure,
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
type WorkingRun = RunOf<'running' | 'writing'>;

// What one decision came to. A rate limit is not a failure yet: the loop
// retries it (ADR 0012).
type Decision =
  | { type: 'action'; action: Action }
  | { type: 'rateLimited'; retryAfterMs: number | undefined }
  | { type: 'failed'; error: RunError };

const TIMED_OUT = Symbol('timed out');

// The failed Steps at the end of the Run, which the circuit breaker counts.
function failedStepsAtEnd(run: Run): number {
  let count = 0;
  for (let i = run.steps.length - 1; i >= 0 && run.steps[i]?.status === 'failed'; i--) count++;
  return count;
}

function withoutRetry<R extends Run>(run: R): R {
  if (!('retry' in run) || !run.retry) return run;
  const { retry: _, ...rest } = run;
  return rest as R;
}

export type RunEngineDeps = {
  agent: Agent;
  web: Web;
  store: Store;
  clock: Clock;
  network: Network;
  // The limits the user has set, read when research begins or continues.
  limits?: Limits | (() => Promise<Limits>);
  // The Agent the user has chosen (the Mock scenario, or the model with an
  // own key), read when a Run starts and recorded on it (ADR 0013).
  chosenAgent?: () => Promise<RunAgent>;
};

const DEFAULT_AGENT: RunAgent = { mode: 'mock', scenario: DEFAULT_MOCK_SCENARIO };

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
  network,
  limits: limitsSource = DEFAULT_LIMITS,
  chosenAgent = async () => DEFAULT_AGENT,
}: RunEngineDeps) {
  // The Run this engine is working on, if any. Only one Run is active at a time.
  let inFlight: InFlight | undefined;

  // Waits for `work`, but no longer than `ms` (ADR 0012). Work that loses is
  // left to finish on its own; its result is ignored.
  async function within<T>(work: Promise<T>, ms: number): Promise<T | typeof TIMED_OUT> {
    const timer = clock.startTimer(ms);
    try {
      return await Promise.race([work, timer.expired.then((): typeof TIMED_OUT => TIMED_OUT)]);
    } finally {
      timer.cancel();
    }
  }

  async function carryOut(action: Action): Promise<StepResult> {
    switch (action.name) {
      case 'search': {
        const results = await within(web.search(action.query), TIMEOUTS.searchMs);
        if (results === TIMED_OUT) throw new WebFailure('search_unavailable');
        return { type: 'search', results };
      }
      case 'open_page': {
        const page = await within(web.readPage(action.url), PAGE_STEP_MS);
        if (page === TIMED_OUT) throw new WebFailure('page_timeout');
        return { type: 'page', ...page };
      }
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
  // unless the user has stopped the Run meanwhile; a second invalid reply in a
  // row fails the Run. A decision that takes too long fails it as
  // `agent_timeout`. It only decides: the caller records the outcome, so a
  // decision that outlives a Cancel can never write to the Run.
  async function decide(run: Run, control: InFlight): Promise<Decision> {
    for (let attempt = 1; ; attempt++) {
      try {
        const action = await within(agent.decide(run), TIMEOUTS.decisionMs);
        if (action === TIMED_OUT) return { type: 'failed', error: runError('agent_timeout') };
        return { type: 'action', action };
      } catch (error) {
        if (error instanceof AgentFailure) {
          return error.code === 'rate_limited'
            ? { type: 'rateLimited', retryAfterMs: error.retryAfterMs }
            : { type: 'failed', error: runError(error.code) };
        }
        if (!(error instanceof InvalidAgentReply)) throw error;
        if (attempt >= MAX_DECISION_ATTEMPTS || control.requested)
          return { type: 'failed', error: runError('invalid_agent_reply') };
      }
    }
  }

  // The engine is the only layer that retries (ADR 0012). After a rate limit
  // the Run records the retry it waits for, so the wait is shown and survives
  // a restart. The wait doubles each time and is never shorter than the
  // service asked for. Once the retries are used up, the Run fails, retryable.
  function afterRateLimit(run: WorkingRun, retryAfterMs: number | undefined): Run {
    const attempt = (run.retry?.attempt ?? 0) + 1;
    if (attempt > MAX_RATE_LIMIT_RETRIES)
      return transitionOrThrow(run, { type: 'fail', error: runError('rate_limited') });
    const delayMs = Math.max(retryAfterMs ?? 0, RATE_LIMIT_BACKOFF_MS * 2 ** (attempt - 1));
    return {
      ...run,
      retry: { code: 'rate_limited', attempt, delayMs, retryAt: clock.now() + delayMs },
    };
  }

  // Waits until a recorded retry is due. Gives what the user asked for if that
  // ends the wait first.
  async function waitForRetry<T extends string>(
    run: Run,
    interrupted: Promise<T>,
  ): Promise<T | undefined> {
    const retry = 'retry' in run ? run.retry : undefined;
    const wait = retry ? retry.retryAt - clock.now() : 0;
    if (wait <= 0) return undefined;
    const outcome = await Promise.race([clock.sleep(wait), interrupted]);
    return outcome ?? undefined;
  }

  // The browser is offline: the Run waits as `paused`, in the phase it was in,
  // and continues by itself once it is back online (ADR 0012).
  async function pause(run: WorkingRun): Promise<Run> {
    const paused = transitionOrThrow(run, { type: 'goOffline' });
    await store.saveRun(paused);
    return paused;
  }

  // A connection error or a timeout while the browser is offline is the
  // network dropping, not a failure of the Run.
  const isNetworkDrop = (code: RunError['code']) =>
    (code === 'connection_error' || code === 'agent_timeout') && !network.isOnline();

  async function fail(run: Run, error: RunError): Promise<Run> {
    run = transitionOrThrow(run, { type: 'fail', error });
    await store.saveRun(run);
    return run;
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
      at: clock.now(),
      ...(stoppedAtLimit && { stoppedAtLimit }),
    });
  }

  // Carries out a saved pending Step and records its outcome.
  async function completeStep(run: Run, pending: PendingStep): Promise<Run> {
    const finished = await carryOutStep(run, pending);
    // A Step that failed while offline is left pending, so it is run again
    // once back online instead of costing the Run a failed Step.
    if (finished.status === 'failed' && !network.isOnline()) return run;
    run = { ...run, steps: [...run.steps.slice(0, -1), finished] };
    if (pending.action.name === 'finish')
      run = transitionOrThrow(run, {
        type: 'finish',
        language: pending.action.language,
        at: clock.now(),
      });
    await store.saveRun(run);
    return run;
  }

  // `failedInARow` is how many Steps in a row had failed when this engine took
  // the Run on: at 3, the circuit breaker stops the Run (ADR 0012).
  async function research(run: Run, control: InFlight, failedInARow: number): Promise<Run> {
    const limits = typeof limitsSource === 'function' ? await limitsSource() : limitsSource;
    // Counts a finished Step; true once too many have failed in a row.
    const tripsBreaker = (step: Step | undefined) => {
      failedInARow = step?.status === 'failed' ? failedInARow + 1 : 0;
      return failedInARow >= MAX_FAILED_STEPS_IN_A_ROW;
    };

    // A Step left pending when the service worker stopped is run again: every
    // Action only reads, so this is safe (ADR 0006).
    const last = run.steps.at(-1);
    if (run.status === 'running' && last?.status === 'pending') {
      run = await completeStep(run, last);
      if (run.status === 'running' && !network.isOnline()) return pause(run);
      if (tripsBreaker(run.steps.at(-1))) return fail(run, runError('repeated_step_failures'));
      if (control.requested && run.status === 'running') return finishEarly(run, control.requested);
    }
    while (run.status === 'running') {
      if (!network.isOnline()) return pause(run);
      // A retry after a rate limit waits for its time, unless the user ends the wait.
      const interrupted = await waitForRetry(run, control.stopped);
      if (interrupted) return finishEarly(run, interrupted);

      const limit = limitReached(run, limits);
      if (limit) {
        run = stopResearching(run, limit);
        await store.saveRun(run);
        break;
      }
      // A decision that is still being made gives way to Cancel or "Write report now".
      const decided = await Promise.race([decide(run, control), control.stopped]);
      if (typeof decided === 'string') return finishEarly(run, decided);
      if (decided.type === 'failed')
        return isNetworkDrop(decided.error.code) ? pause(run) : fail(run, decided.error);
      if (decided.type === 'rateLimited') {
        run = afterRateLimit(run, decided.retryAfterMs);
        await store.saveRun(run);
        continue;
      }

      // Saved as pending before it runs, so a restart can run it again (ADR 0006).
      const pending: PendingStep = {
        status: 'pending',
        action: decided.action,
        startedAt: clock.now(),
      };
      run = { ...withoutRetry(run), steps: [...run.steps, pending] };
      await store.saveRun(run);

      run = await completeStep(run, pending);
      if (run.status === 'running' && !network.isOnline()) return pause(run);
      if (tripsBreaker(run.steps.at(-1))) return fail(run, runError('repeated_step_failures'));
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

  // Writes the Report, starting again after a rate limit once its retry is
  // due, until the Run is done, has failed or has been cancelled.
  async function writeReport(run: Run, control: InFlight): Promise<Run> {
    while (run.status === 'writing') {
      if (!network.isOnline()) return pause(run);
      if (await waitForRetry(run, control.cancelled)) {
        run = transitionOrThrow(run, { type: 'cancel' });
        await store.saveRun(run);
        return run;
      }
      run = await streamReport(run, control);
    }
    return run;
  }

  // Collects the streamed Report in memory and saves it once, complete, with
  // `reportComplete`: no partial Report is ever saved (ADR 0013). The text is
  // still streamed so that a stall is noticed: no chunk for
  // TIMEOUTS.reportSilenceMs fails the Run as `agent_timeout` (ADR 0012). An
  // empty chunk is the Agent still thinking, so it counts too.
  // After a rate limit the Run is given back still writing, with the retry
  // it waits for. A Run that stops writing any other way keeps no Report.
  async function streamReport(run: Run, control: InFlight): Promise<Run> {
    if (run.status !== 'writing')
      throw new Error(`Cannot write the Report while the Run is ${run.status}`);
    // A Report interrupted part way is written again from the start (ADR 0006),
    // after a restart or a rate limit too, so the time the panel counts from
    // starts again with it (ADR 0013).
    let writing: WorkingRun = run;
    if (run.writingStartedAt !== clock.now()) {
      writing = { ...run, writingStartedAt: clock.now() };
      await store.saveRun(writing);
    }
    let report = '';

    const goOffline = (from: WorkingRun) => transitionOrThrow(from, { type: 'goOffline' });
    const chunks = agent.writeReport(reportBriefOf(run))[Symbol.asyncIterator]();
    // Ends writing without waiting for the Agent, which may be stuck.
    const stop = async (next: Run) => {
      void Promise.resolve(chunks.return?.()).catch(() => {});
      await store.saveRun(next);
      return next;
    };
    for (;;) {
      // Cancel ends a Report in progress; "Write report now" has no more to do.
      let next: IteratorResult<string> | 'cancelled' | typeof TIMED_OUT;
      try {
        next = await within(
          Promise.race([chunks.next(), control.cancelled]),
          TIMEOUTS.reportSilenceMs,
        );
      } catch (error) {
        if (!(error instanceof AgentFailure)) throw error;
        return await stop(
          error.code === 'rate_limited'
            ? afterRateLimit(writing, error.retryAfterMs)
            : isNetworkDrop(error.code)
              ? goOffline(writing)
              : transitionOrThrow(writing, { type: 'fail', error: runError(error.code) }),
        );
      }
      if (next === 'cancelled') return await stop(transitionOrThrow(writing, { type: 'cancel' }));
      if (next === TIMED_OUT)
        return await stop(
          isNetworkDrop('agent_timeout')
            ? goOffline(writing)
            : transitionOrThrow(writing, { type: 'fail', error: runError('agent_timeout') }),
        );
      if (next.done) break;
      // The partial Report is dropped: it is written again once back online.
      if (!network.isOnline()) return await stop(goOffline(writing));
      // The Agent is answering, so the retry the Run waited for is over; saved once,
      // so the panel stops showing the wait.
      if (writing.retry) {
        writing = withoutRetry(writing);
        await store.saveRun(writing);
      }
      report += next.value;
    }
    const done = transitionOrThrow(writing, { type: 'reportComplete', report });
    await store.saveRun(done);
    return done;
  }

  // Set while a Run is being started or resumed, so two in the same moment
  // cannot both pass the check for an active Run before either has saved it.
  let starting = false;
  const alreadyActive = () =>
    new Error('A Run is already active; only one Run can be active at a time');

  // Carries the Run this engine has claimed through to its end. A resumed Run
  // starts the circuit breaker's count afresh; one carried on after a restart
  // keeps it.
  async function drive(run: Run, control: InFlight, resumed = false): Promise<Run> {
    try {
      run = await research(run, control, resumed ? 0 : failedStepsAtEnd(run));
      if (run.status === 'writing') run = await writeReport(run, control);
      return run;
    } finally {
      if (inFlight === control) inFlight = undefined;
    }
  }

  // Set while `continueActiveRun` has claimed the engine but not yet read
  // whether there is a Run to continue. A Start or Resume that arrives in
  // that moment, e.g. the one that woke the service worker, waits for the
  // check instead of failing as if a Run were active.
  let checkingForActiveRun: Promise<void> | undefined;
  async function afterActiveRunCheck(): Promise<void> {
    while (checkingForActiveRun) await checkingForActiveRun;
  }

  // Reads the active Run for `continueActiveRun` and decides whether this
  // engine carries it on. When there is nothing to carry on, the claim is
  // released before this resolves, so a waiting Start sees the engine free.
  async function claimActiveRun(
    control: InFlight,
  ): Promise<{ run: Run; resumed: boolean } | undefined> {
    let run: Run | undefined;
    try {
      run = await store.getActiveRun();
      // A `paused` Run continues once the browser is back online (checked on
      // the keep-alive alarm); the circuit breaker's count starts afresh.
      if (run?.status === 'paused' && network.isOnline() && !control.requested) {
        run = transitionOrThrow(run, { type: 'backOnline', at: clock.now() });
        await store.saveRun(run);
        return { run, resumed: true };
      }
    } catch (error) {
      inFlight = undefined;
      throw error;
    }
    if (run?.status === 'running' || run?.status === 'writing') return { run, resumed: false };
    inFlight = undefined;
    if (run && control.requested === 'cancel')
      await store.saveRun(transitionOrThrow(run, { type: 'cancel' }));
    return undefined;
  }

  async function addNewRun(question: string): Promise<Run> {
    await afterActiveRunCheck();
    if (starting || inFlight) throw alreadyActive();
    starting = true;
    try {
      if (await store.getActiveRun()) throw alreadyActive();
      const agent = await chosenAgent();
      const run: Run = {
        schemaVersion: RUN_SCHEMA_VERSION,
        id: crypto.randomUUID(),
        question,
        createdAt: clock.now(),
        agent,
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
    // the active Run is not researching, writing or `paused`. A `paused` Run
    // returns to the phase it was in once the browser is back online, and
    // waits while it is not.
    async continueActiveRun(): Promise<void> {
      if (starting || inFlight) return;
      // Claimed before the Store is read, so a Cancel that arrives meanwhile
      // reaches this Run's loop.
      const control = newInFlight();
      inFlight = control;
      const claim = claimActiveRun(control);
      const check = claim.then(
        () => undefined,
        () => undefined,
      );
      checkingForActiveRun = check;
      let claimed: Awaited<typeof claim>;
      try {
        claimed = await claim;
      } finally {
        if (checkingForActiveRun === check) checkingForActiveRun = undefined;
      }
      if (claimed) await drive(claimed.run, control, claimed.resumed);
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
      await afterActiveRunCheck();
      if (starting || inFlight) throw alreadyActive();
      starting = true;
      let run: Run;
      let control: InFlight;
      try {
        if (await store.getActiveRun()) throw alreadyActive();
        const stopped = await store.getRun(runId);
        if (!stopped) throw new Error(`There is no Run ${runId} to resume`);
        run = transitionOrThrow(stopped, { type: 'resume', at: clock.now() });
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
      await drive(run, control, true);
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
