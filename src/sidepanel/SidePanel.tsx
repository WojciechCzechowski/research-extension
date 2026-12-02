import {
  useEffect,
  useId,
  useRef,
  useState,
  type FormEvent,
  type KeyboardEvent,
} from "react";
import { sendCommand } from "../shared/commands";
import { LIMIT_NAMES, SLOW_STEP_MS } from "../shared/limits";
import {
  isActive,
  isRun,
  isRunIndex,
  pageOf,
  RUN_INDEX_KEY,
  runKey,
  type Run,
  type StepFailureCode,
  type Step,
} from "../shared/run";
import {
  isKeyProblem,
  KEY_PROBLEM_KEY,
  KEY_PROBLEM_NOTICES,
} from "../shared/apiKey";
import {
  isLimits,
  isMockScenario,
  isMode,
  isModel,
  LIMITS_KEY,
  limitsOf,
  MOCK_SCENARIO_KEY,
  MOCK_SCENARIO_NAMES,
  mockScenarioOf,
  MODE_KEY,
  MODE_NAMES,
  modeOf,
  MODEL_KEY,
  MODEL_NAMES,
  modelOf,
} from "../shared/settings";
import { RUN_FAILURE_MESSAGES, retryMessage } from "../shared/runErrors";
import { useStoredValue } from "../shared/useStoredValue";
import { ErrorBoundary, SectionFailed } from "./ErrorBoundary";
import { History } from "./History";
import { Report } from "./Report";
import { SettingsView } from "./Settings";
import { StatusAnnouncer } from "./StatusAnnouncer";
import { useQuestionDraft } from "./questionDraft";

// The side panel is a view of storage (ADR 0007): it sends one-way commands
// and renders the latest Run as the service worker saves it.
export function SidePanel() {
  const latestRunId = useStoredValue(RUN_INDEX_KEY, isRunIndex)?.at(-1);
  const latestRun = useStoredValue(
    latestRunId === undefined ? undefined : runKey(latestRunId),
    isRun,
  );
  const runIsActive = latestRun !== undefined && isActive(latestRun);
  // A Run reopened from History is shown in place of the latest one.
  const [openedId, setOpenedId] = useState<string>();
  const opened = useStoredValue(
    openedId === undefined ? undefined : runKey(openedId),
    isRun,
  );
  const run = openedId === undefined ? latestRun : opened;
  // A newly started Run is what the user wants to see.
  useEffect(() => setOpenedId(undefined), [latestRunId]);
  const heading = useRef<HTMLHeadingElement>(null);
  // The panel shows either the research view or the Settings view, never both
  // (ticket 21). A Run keeps going either way: it lives in the service worker.
  const [view, setView] = useState<"research" | "settings">("research");
  const gear = useRef<HTMLButtonElement>(null);
  const returnFocusToGear = useRef(false);
  useEffect(() => {
    if (view !== "research" || !returnFocusToGear.current) return;
    returnFocusToGear.current = false;
    gear.current?.focus();
  }, [view]);

  return (
    <main>
      <header className="panel-header">
        <h1 ref={heading} tabIndex={-1}>
          Deep Research
        </h1>
        {view === "research" && (
          <button
            ref={gear}
            type="button"
            aria-label="Settings"
            className="gear"
            onClick={() => setView("settings")}
          >
            <span aria-hidden="true">⚙</span>
          </button>
        )}
      </header>
      <StatusAnnouncer run={latestRun} />
      {view === "settings" && <FailureWhileAway run={latestRun} />}
      {view === "settings" ? (
        <SettingsView
          onBack={() => {
            returnFocusToGear.current = true;
            setView("research");
          }}
        />
      ) : (
        <>
          <ErrorBoundary fallback={<SectionFailed />}>
            <NextRunSummary />
            <KeyProblemNotice />
          </ErrorBoundary>
          <ErrorBoundary fallback={<SectionFailed />}>
            <QuestionForm runIsActive={runIsActive} />
          </ErrorBoundary>
          {openedId !== undefined && (
            <button
              type="button"
              onClick={() => {
                setOpenedId(undefined);
                heading.current?.focus();
              }}
            >
              Back to the latest Run
            </button>
          )}
          {openedId !== undefined && !run && (
            <p>This run can't be displayed</p>
          )}
          {run && <RunView run={run} runIsActive={runIsActive} />}
          <ErrorBoundary fallback={<SectionFailed />}>
            <History openedId={openedId} onOpen={setOpenedId} />
          </ErrorBoundary>
        </>
      )}
    </main>
  );
}

// The Run's own alert is not rendered while Settings is open, so a Run that
// fails meanwhile is announced here. The region is present before its text,
// so screen readers announce it; a failure from before Settings was opened
// was already announced and is not repeated.
function FailureWhileAway({ run }: { run: Run | undefined }) {
  const [failedBefore] = useState(() => run?.status === "failed" && run.id);
  const failure =
    run?.status === "failed" && run.id !== failedBefore ? run : undefined;
  return (
    <div role="alert">
      {failure && <p>{RUN_FAILURE_MESSAGES[failure.error.code]}</p>}
    </div>
  );
}

// What the next Run will use, so the user need not open Settings to check.
function NextRunSummary() {
  const mode = modeOf(useStoredValue(MODE_KEY, isMode));
  const scenario = mockScenarioOf(
    useStoredValue(MOCK_SCENARIO_KEY, isMockScenario),
  );
  const model = modelOf(useStoredValue(MODEL_KEY, isModel));
  const detail =
    mode === "mock"
      ? `${MOCK_SCENARIO_NAMES[scenario]} scenario`
      : MODEL_NAMES[model];
  return (
    <p className="hint">{`Next Run: ${MODE_NAMES[mode]}, ${detail}`}</p>
  );
}

// The key problem itself is explained next to the key field in Settings; here
// the research view only points there.
function KeyProblemNotice() {
  const mode = modeOf(useStoredValue(MODE_KEY, isMode));
  const problem = useStoredValue(KEY_PROBLEM_KEY, isKeyProblem);
  if (mode !== "ownKey" || !problem) return null;
  return <p>{KEY_PROBLEM_NOTICES[problem]}</p>;
}

function QuestionForm({ runIsActive }: { runIsActive: boolean }) {
  const [question, setQuestion] = useQuestionDraft();
  const trimmed = question.trim();
  const reasonId = useId();
  const hintId = useId();

  const start = (event: FormEvent) => {
    event.preventDefault();
    if (!trimmed || runIsActive) return;
    sendCommand({ type: "start", question: trimmed });
  };

  // Cmd/Ctrl+Enter starts the Run from the question field; Enter alone is a
  // new line.
  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key !== "Enter" || !(event.metaKey || event.ctrlKey)) return;
    // Enter that confirms an input method's composition is not a shortcut.
    if (event.nativeEvent.isComposing) return;
    event.preventDefault();
    start(event);
  };

  return (
    <form onSubmit={start}>
      <label htmlFor="question">Research question</label>
      <textarea
        id="question"
        value={question}
        onChange={(event) => setQuestion(event.target.value)}
        onKeyDown={onKeyDown}
        aria-describedby={hintId}
      />
      <p id={hintId} className="hint">
        Press Ctrl+Enter (⌘+Enter on a Mac) to start.
      </p>
      <button
        type="submit"
        disabled={!trimmed || runIsActive}
        aria-describedby={runIsActive ? reasonId : undefined}
      >
        Start
      </button>
      {runIsActive && (
        <p id={reasonId}>
          A Run is already in progress. Cancel it or wait for it to finish to
          start another.
        </p>
      )}
    </form>
  );
}

const statusText: Record<Run["status"], string> = {
  running: "Researching…",
  writing: "Writing report…",
  done: "Done",
  cancelled: "Cancelled",
  failed: "Failed",
  interrupted: "Interrupted",
  paused: "Paused: waiting for the network…",
};

function RunView({ run, runIsActive }: { run: Run; runIsActive: boolean }) {
  const reportId = useId();
  const hasReport = run.status === "writing" || run.status === "done";
  return (
    <section aria-labelledby="run-question">
      <h2 id="run-question">{run.question}</h2>
      <p>{statusText[run.status]}</p>
      {/* Focus is never moved for the user; this lets them go when they choose
          (ADR 0011). */}
      {hasReport && (
        <button
          type="button"
          onClick={() => document.getElementById(reportId)?.focus()}
        >
          Go to report
        </button>
      )}
      {/* Always present, so screen readers announce the message when it is
          added; an alert inserted with its text already in it is often missed. */}
      <div role="alert">
        {run.status === "failed" && (
          <p>{RUN_FAILURE_MESSAGES[run.error.code]}</p>
        )}
      </div>
      {(run.status === "running" || run.status === "writing") && run.retry && (
        <p>{retryMessage(run.retry)}</p>
      )}
      {(run.status === "writing" || run.status === "done") &&
        run.stoppedAtLimit && (
          <p>
            Stopped at the {LIMIT_NAMES[run.stoppedAtLimit]}, so the Report
            covers what was gathered by then.
          </p>
        )}
      {isActive(run) && <RunControls run={run} />}
      {canResume(run) && (!runIsActive || isActive(run)) && (
        <ResumeControl run={run} />
      )}
      <ErrorBoundary fallback={<SectionFailed />}>
        <StepList run={run} />
      </ErrorBoundary>
      {run.status === "done" && (
        <p>
          <a
            href={`../report/index.html?run=${encodeURIComponent(run.id)}`}
            target="_blank"
            rel="noopener noreferrer"
          >
            Open full report (opens in new tab)
          </a>
        </p>
      )}
      {hasReport && <Report run={run} id={reportId} />}
    </section>
  );
}

// "Write report now" keeps the research gathered so far; Cancel discards it, so
// it asks first in a native dialog.
function RunControls({ run }: { run: Run }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  return (
    <div>
      {run.status === "running" && (
        <button type="button" onClick={() => sendCommand({ type: "writeNow" })}>
          Write report now
        </button>
      )}
      <button type="button" onClick={() => dialog.current?.showModal()}>
        Cancel Run
      </button>
      <dialog ref={dialog} aria-labelledby={titleId}>
        <h2 id={titleId}>Cancel this Run?</h2>
        <p>
          Cancelling will discard what has been gathered so far. No Report will
          be written.
        </p>
        <button
          type="button"
          onClick={() => {
            dialog.current?.close();
            sendCommand({ type: "cancel" });
          }}
        >
          Discard and cancel
        </button>
        <button type="button" onClick={() => dialog.current?.close()}>
          Keep the Run
        </button>
      </dialog>
    </div>
  );
}

// Resume is offered only where it can help: after a browser restart, or after
// a failure that retrying may get past (ADR 0008).
function canResume(run: Run): boolean {
  return (
    run.status === "interrupted" ||
    (run.status === "failed" && run.error.retryable)
  );
}

function ResumeControl({ run }: { run: Run }) {
  return (
    <div>
      {run.status === "interrupted" && (
        <p>
          This Run stopped when the browser or the extension restarted. Resume
          to continue from where it stopped.
        </p>
      )}
      <button
        type="button"
        onClick={() => sendCommand({ type: "resume", runId: run.id })}
      >
        Resume
      </button>
    </div>
  );
}

function StepList({ run }: { run: Run }) {
  return (
    <>
      {run.status === "running" && (
        <>
          <Progress run={run} />
          <SlowStepMessage run={run} />
        </>
      )}
      {/* A log, so it reads as one, but not live: progress is announced by the
          status region instead of every Step and Note (ADR 0011). */}
      <div role="log" aria-live="off" aria-label="Steps">
        <ol>
          {run.steps.map((step, index) => (
            <li key={index}>
              <p>{stepLabel(step)}</p>
              {step.status === "failed" && (
                <p>
                  <span aria-hidden="true">✕ </span>
                  {failureText[step.failure.code]}
                </p>
              )}
              <StepNote note={run.steps[index + 1]?.action.notes} />
            </li>
          ))}
        </ol>
      </div>
    </>
  );
}

// A Note is what the Agent chose to keep from a Step's result, so it arrives with the
// next Action (ADR 0005) and is shown under the Step it is about.
function StepNote({ note }: { note: string | undefined }) {
  if (!note) return null;
  return (
    <p>
      <strong>Note:</strong> {note}
    </p>
  );
}

const failureText: Record<StepFailureCode, string> = {
  page_blocked: "Blocked: the site refused access",
  page_timeout: "Timed out: the site took too long to respond",
  extraction_empty: "Empty: no readable text on the page",
  url_not_allowed: "Not allowed: URL wasn’t in the search results",
  search_unavailable: "Search unavailable: the search could not be reached",
};

function Progress({ run }: { run: Run }) {
  const pages = run.steps.filter(
    (step) => step.action.name === "open_page",
  ).length;
  const { maxSteps, maxPages } = limitsOf(useStoredValue(LIMITS_KEY, isLimits));
  return (
    <p>
      {`Step ${run.steps.length} of ${maxSteps}`}
      {pages > 0 && ` · Page ${pages} of ${maxPages}`}
    </p>
  );
}

// When the Run last made progress: its latest Step started or finished, or the
// Run itself was created while the Agent decides on the first Action.
function lastProgressAt(run: Run): number {
  const last = run.steps.at(-1);
  if (!last) return run.createdAt;
  return last.status === "pending" ? last.startedAt : last.finishedAt;
}

function SlowStepMessage({ run }: { run: Run }) {
  const since = lastProgressAt(run);
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    const wait = since + SLOW_STEP_MS - Date.now();
    if (wait <= 0) {
      setNow(Date.now());
      return;
    }
    const timer = setTimeout(() => setNow(Date.now()), wait);
    return () => clearTimeout(timer);
  }, [since]);

  if (now - since < SLOW_STEP_MS) return null;
  return <p>Taking longer than usual. You can wait or write the report now.</p>;
}

function stepLabel(step: Step): string {
  switch (step.action.name) {
    case "search":
      return `Searching: ${step.action.query}`;
    case "open_page": {
      // The page's title is only known once it has been read.
      return `Reading: ${pageOf(step)?.title ?? step.action.url}`;
    }
    case "finish":
      return "Finished researching";
  }
}
