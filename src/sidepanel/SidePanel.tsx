import {
  useEffect,
  useId,
  useRef,
  useState,
  type FormEvent,
  type KeyboardEvent,
  type ReactNode,
} from "react";
import { sendCommand } from "../shared/commands";
import { LIMIT_NAMES, SLOW_STEP_MS, slowWritingMs } from "../shared/limits";
import {
  isActive,
  isRun,
  isRunIndex,
  pageOf,
  RUN_INDEX_KEY,
  runKey,
  type Run,
  type RunOf,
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
import { Icon, type IconName } from "./Icon";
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
  // Once a Run is shown it leads, and the composer folds into a "New
  // research" button (ticket 28). `composing` is the user's choice: opened
  // with New research, or folded with Back. Until they choose, the composer
  // is open only while a half-typed question is waiting in it.
  const [question, setQuestion] = useQuestionDraft();
  const [composing, setComposing] = useState<boolean>();
  const composerFolded =
    run !== undefined &&
    (composing === false || (composing === undefined && question === ""));
  // New research starts afresh: the composer the user opened takes the place
  // of a Run that has ended (ticket 31). A composer open only because a
  // question is waiting never hides a Run, so a Run that ends meanwhile does
  // not vanish; nor does an active Run, with its progress and Cancel.
  const runHidden = run !== undefined && composing === true && !runIsActive;
  // Commands are one-way, so the question stays in the field until its Run
  // appears: if the Run does not start, the user has not lost what they typed.
  const startSent = useRef(false);
  // A newly started Run is what the user wants to see. Reading the latest
  // Run's id when the panel opens is not a new Run: a Run reopened from
  // History before that read lands must stay open.
  const shownRunId = useRef<string>(undefined);
  useEffect(() => {
    const previous = shownRunId.current;
    shownRunId.current = latestRunId;
    if (latestRunId === undefined || latestRunId === previous) return;
    if (previous !== undefined) {
      setOpenedId(undefined);
      setComposing(undefined);
    }
    if (startSent.current) {
      startSent.current = false;
      setQuestion("");
    }
  }, [latestRunId]);
  const heading = useRef<HTMLHeadingElement>(null);
  // The panel shows one view at a time: research, Settings (ticket 21) or
  // History (ticket 22). A Run keeps going either way: it lives in the
  // service worker.
  const [view, setView] = useState<"research" | "settings" | "history">(
    "research",
  );
  const gear = useRef<HTMLButtonElement>(null);
  const historyButton = useRef<HTMLButtonElement>(null);
  // Where focus goes when the research view comes back: the header button
  // that opened the view, or the reopened Run's question.
  const focusOnReturn = useRef<"gear" | "history" | "run">(undefined);
  // A reopened Run is read from storage after the view switches, and a Run
  // comes back when the composer folds, so its question takes focus once it
  // is shown.
  useEffect(() => {
    if (view !== "research" || !focusOnReturn.current) return;
    const target = focusOnReturn.current;
    if (target === "run") {
      const question = document.getElementById(RUN_QUESTION_ID);
      if (!run || !question) return;
      focusOnReturn.current = undefined;
      question.focus();
      return;
    }
    focusOnReturn.current = undefined;
    if (target === "gear") gear.current?.focus();
    else historyButton.current?.focus();
  }, [view, run, runHidden]);
  const backToResearch = (focus: "gear" | "history" | "run") => {
    focusOnReturn.current = focus;
    setView("research");
  };

  return (
    <main>
      <header className="panel-header">
        <h1 ref={heading} tabIndex={-1} className="app-title">
          <Icon name="logo" />
          Claude Research
        </h1>
        {view === "research" && (
          <div className="header-actions">
            <button
              ref={historyButton}
              type="button"
              aria-label="History"
              className="icon-button"
              onClick={() => setView("history")}
            >
              <Icon name="history" />
            </button>
            <button
              ref={gear}
              type="button"
              aria-label="Settings"
              className="icon-button"
              onClick={() => setView("settings")}
            >
              <Icon name="settings" />
            </button>
          </div>
        )}
      </header>
      <div className="panel-content">
        <StatusAnnouncer run={latestRun} />
        {view !== "research" && <FailureWhileAway run={latestRun} />}
        {view === "settings" && (
          <SettingsView onBack={() => backToResearch("gear")} />
        )}
        {view === "history" && (
          <ErrorBoundary fallback={<SectionFailed />}>
            <History
              openedId={openedId}
              onOpen={(id) => {
                // The latest Run is shown as itself, so "Back to the latest
                // Run" is only offered for an older one.
                setOpenedId(id === latestRunId ? undefined : id);
                setComposing(false);
                backToResearch("run");
              }}
              onBack={() => backToResearch("history")}
            />
          </ErrorBoundary>
        )}
        {view === "research" && (
          <>
            <ErrorBoundary fallback={<SectionFailed />}>
              <KeyProblemNotice />
            </ErrorBoundary>
            {runHidden && (
              <button
                type="button"
                className="button ghost back-to-latest"
                onClick={() => {
                  focusOnReturn.current = "run";
                  setComposing(false);
                }}
              >
                <Icon name="back" size={16} />
                {run.status === "done" ? "Back to the report" : "Back to the Run"}
              </button>
            )}
            {!composerFolded && (
              <ErrorBoundary fallback={<SectionFailed />}>
                <QuestionForm
                  question={question}
                  setQuestion={setQuestion}
                  runIsActive={runIsActive}
                  focusOnOpen={composing === true}
                  onStart={() => {
                    startSent.current = true;
                    // The composer folds once the new Run is shown; focus
                    // follows the user's question there instead of being lost.
                    focusOnReturn.current = "run";
                  }}
                />
              </ErrorBoundary>
            )}
            {openedId !== undefined && !runHidden && (
              <button
                type="button"
                className="button ghost back-to-latest"
                onClick={() => {
                  focusOnReturn.current = undefined;
                  setOpenedId(undefined);
                  setComposing(false);
                  heading.current?.focus();
                }}
              >
                <Icon name="back" size={16} />
                Back to the latest Run
              </button>
            )}
            {openedId !== undefined && !run && !runHidden && (
              <p className="notice danger">This run can't be displayed</p>
            )}
            {run && !runHidden && (
              <RunView
                run={run}
                runIsActive={runIsActive}
                // In the Run's own row of actions, where the Run's controls
                // were while it was active, so nothing moves when it ends.
                // Only one Run can be active (ADR 0008), so there is no New
                // research until it ends (ticket 31).
                onNewResearch={
                  composerFolded && !runIsActive
                    ? () => setComposing(true)
                    : undefined
                }
              />
            )}
            {openedId === undefined && latestRunId === undefined && (
              <p className="hint empty-state">
                Ask a question and start a Run. Its Steps and Report appear here.
              </p>
            )}
          </>
        )}
      </div>
    </main>
  );
}

const RUN_QUESTION_ID = "run-question";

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
      {failure && (
        <p className="notice danger">
          {RUN_FAILURE_MESSAGES[failure.error.code]}
        </p>
      )}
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
  return <p className="hint">{`Next Run: ${MODE_NAMES[mode]}, ${detail}`}</p>;
}

// The key problem itself is explained next to the key field in Settings; here
// the research view only points there.
function KeyProblemNotice() {
  const mode = modeOf(useStoredValue(MODE_KEY, isMode));
  const problem = useStoredValue(KEY_PROBLEM_KEY, isKeyProblem);
  if (mode !== "ownKey" || !problem) return null;
  return <p className="notice warning">{KEY_PROBLEM_NOTICES[problem]}</p>;
}

function QuestionForm({
  question,
  setQuestion,
  runIsActive,
  focusOnOpen,
  onStart,
}: {
  question: string;
  setQuestion: (question: string) => void;
  runIsActive: boolean;
  // Opened by "New research": the user asked for it, so focus goes to the
  // field (ADR 0011 is about focus the user did not ask to move).
  focusOnOpen: boolean;
  onStart: () => void;
}) {
  const trimmed = question.trim();
  const reasonId = useId();
  const hintId = useId();
  const field = useRef<HTMLTextAreaElement>(null);
  // Only when the composer opens, not each time `focusOnOpen` changes.
  const focusOnMount = useRef(focusOnOpen);
  useEffect(() => {
    if (focusOnMount.current) field.current?.focus();
  }, []);

  const start = (event: FormEvent) => {
    event.preventDefault();
    if (!trimmed || runIsActive) return;
    sendCommand({ type: "start", question: trimmed });
    onStart();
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
    <form onSubmit={start} className="card composer">
      <label htmlFor="question" className="label">
        Research question
      </label>
      <textarea
        ref={field}
        id="question"
        value={question}
        placeholder="What do you want to find out?"
        onChange={(event) => setQuestion(event.target.value)}
        onKeyDown={onKeyDown}
        aria-describedby={hintId}
      />
      <p id={hintId} className="hint composer-shortcut">
        Ctrl+Enter (⌘+Enter on a Mac) to start
      </p>
      <div className="composer-footer">
        <div className="composer-meta">
          <ErrorBoundary fallback={null}>
            <NextRunSummary />
          </ErrorBoundary>
        </div>
        <button
          type="submit"
          className="button primary"
          disabled={!trimmed || runIsActive}
          aria-describedby={runIsActive ? reasonId : undefined}
        >
          Start
        </button>
      </div>
      {runIsActive && (
        <p id={reasonId} className="hint">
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

// The badge's colour says the same as its text, at a glance.
const statusTone: Record<Run["status"], string> = {
  running: "active",
  writing: "active",
  done: "success",
  cancelled: "",
  failed: "danger",
  interrupted: "warning",
  paused: "warning",
};

function RunView({
  run,
  runIsActive,
  onNewResearch,
}: {
  run: Run;
  runIsActive: boolean;
  onNewResearch: (() => void) | undefined;
}) {
  const reportId = useId();
  const hasReport = run.status === "writing" || run.status === "done";
  return (
    <section aria-labelledby={RUN_QUESTION_ID} className="run">
      <h2 id={RUN_QUESTION_ID} tabIndex={-1} className="run-question">
        {run.question}
      </h2>
      <div className="run-meta">
        <span className={`badge ${statusTone[run.status]}`}>
          {statusText[run.status]}
        </span>
        {run.status === "running" && <Progress run={run} />}
      </div>
      {/* Always present, so screen readers announce the message when it is
          added; an alert inserted with its text already in it is often missed. */}
      <div role="alert">
        {run.status === "failed" && (
          <p className="notice danger">{RUN_FAILURE_MESSAGES[run.error.code]}</p>
        )}
      </div>
      {(run.status === "running" || run.status === "writing") && run.retry && (
        <p className="notice warning">{retryMessage(run.retry)}</p>
      )}
      {run.status === "running" && <SlowStepMessage run={run} />}
      {/* A rate-limit wait has its own message above. */}
      {run.status === "writing" && !run.retry && (
        <SlowWritingMessage run={run} />
      )}
      {(run.status === "writing" || run.status === "done") &&
        run.stoppedAtLimit && (
          <p className="notice">
            Stopped at the {LIMIT_NAMES[run.stoppedAtLimit]}, so the Report
            covers what was gathered by then.
          </p>
        )}
      {run.status === "interrupted" && (
        <p className="notice warning">
          This Run stopped when the browser or the extension restarted. Resume
          to continue from where it stopped.
        </p>
      )}
      <div className="button-row">
        {canResume(run) && (!runIsActive || isActive(run)) && (
          <button
            type="button"
            className="button primary"
            onClick={() => sendCommand({ type: "resume", runId: run.id })}
          >
            Resume
          </button>
        )}
        {/* Focus is never moved for the user; this lets them go when they
            choose (ADR 0011). A sighted user sees the Report right below, so
            it shows only when a keyboard reaches it, like a skip link. There
            is nothing to go to until the Report is complete (ADR 0013). */}
        {run.status === "done" && (
          <button
            type="button"
            className="button skip-link"
            onClick={() => document.getElementById(reportId)?.focus()}
          >
            Go to report
          </button>
        )}
        {run.status === "done" && (
          <a
            className="button"
            href={`../report/index.html?run=${encodeURIComponent(run.id)}`}
            target="_blank"
            rel="noopener noreferrer"
          >
            Open full report{" "}
            <span className="visually-hidden">(opens in new tab)</span>
            <Icon name="external" size={14} />
          </a>
        )}
        {isActive(run) && <RunControls run={run} />}
        {onNewResearch && (
          <button type="button" className="button" onClick={onNewResearch}>
            <Icon name="plus" size={16} />
            New research
          </button>
        )}
      </div>
      <ErrorBoundary fallback={<SectionFailed />}>
        <StepList run={run} />
      </ErrorBoundary>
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
    <>
      {run.status === "running" && (
        <button
          type="button"
          className="button primary"
          onClick={() => sendCommand({ type: "writeNow" })}
        >
          Write report now
        </button>
      )}
      <button
        type="button"
        className="button danger"
        onClick={() => dialog.current?.showModal()}
      >
        Cancel Run
      </button>
      <dialog ref={dialog} aria-labelledby={titleId}>
        <h2 id={titleId}>Cancel this Run?</h2>
        <p>
          Cancelling will discard what has been gathered so far. No Report will
          be written.
        </p>
        <div className="button-row">
          <button
            type="button"
            className="button"
            onClick={() => dialog.current?.close()}
          >
            Keep the Run
          </button>
          <button
            type="button"
            className="button danger"
            onClick={() => {
              dialog.current?.close();
              sendCommand({ type: "cancel" });
            }}
          >
            Discard and cancel
          </button>
        </div>
      </dialog>
    </>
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

// The Steps are what the user watches while the Run researches and while its
// Report is written. Once the Report is done they fold under a summary, in the
// same change that shows the Report, so the Report leads (ADR 0013).
function StepList({ run }: { run: Run }) {
  if (run.steps.length === 0) return null;
  const pages = run.steps.filter((step) => pageOf(step)).length;
  const open = run.status !== "done";
  return (
    <details className="steps" open={open}>
      <summary>
        Research steps
        <span className="hint">
          {`${run.steps.length} ${run.steps.length === 1 ? "Step" : "Steps"}`}
          {pages > 0 && ` · ${pages} ${pages === 1 ? "page" : "pages"} read`}
        </span>
      </summary>
      {/* A log, so it reads as one, but not live: progress is announced by the
          status region instead of every Step and Note (ADR 0011). */}
      <div role="log" aria-live="off" aria-label="Steps">
        <ol className="timeline">
          {run.steps.map((step, index) => (
            <li key={index} className={`step ${stepState(step)}`}>
              <span className="step-icon">
                <Icon name={stepIcon(step)} size={13} />
              </span>
              <div className="step-body">
                <p>{stepLabel(step)}</p>
                {step.status === "failed" && (
                  <p className="step-failure">
                    {failureText[step.failure.code]}
                  </p>
                )}
                <StepNote note={run.steps[index + 1]?.action.notes} />
              </div>
            </li>
          ))}
          <EndingRow run={run} />
        </ol>
      </div>
    </details>
  );
}

// The timeline ends with how the Run ended or what it is doing after its
// Steps, so a stopped Run never ends on a Step that looks like success
// (tickets 27 and 30). These rows are not Steps: they come from the Run's
// status and the phase it reached.
type EndingRow = { label: string; state: string; icon: IconName };

const pendingRow = (label: string): EndingRow => ({ label, state: "is-pending", icon: "page" });

function endingRow(run: Run): EndingRow | undefined {
  if (reachedWriting(run)) {
    switch (run.status) {
      case "writing":
      case "paused":
        return pendingRow("Writing the report…");
      case "done":
        return { label: "Report written", state: "is-done-finish", icon: "check" };
      case "cancelled":
        return { label: "Cancelled while writing the report", state: "is-stopped", icon: "cross" };
      case "failed":
        return { label: "The report could not be written", state: "is-failed", icon: "cross" };
      case "interrupted":
        return { label: "Writing the report stopped", state: "is-interrupted", icon: "cross" };
      case "running":
        return undefined;
    }
  }
  switch (run.status) {
    case "cancelled":
      return { label: "Research cancelled", state: "is-stopped", icon: "cross" };
    case "failed":
      return { label: "Research stopped", state: "is-failed", icon: "cross" };
    case "interrupted":
      return { label: "Research stopped", state: "is-interrupted", icon: "cross" };
    default:
      // Still researching: the latest Step shows what is happening.
      return undefined;
  }
}

// Whether the Run got as far as writing its Report. "Write report now" and the
// limits end research without a `finish` Step, so the phase is read from the
// Run; a cancelled Run keeps no phase, so its last Step is the only sign.
function reachedWriting(run: Run): boolean {
  switch (run.status) {
    case "writing":
    case "done":
      return true;
    case "failed":
    case "interrupted":
    case "paused":
      return run.stoppedIn.phase === "writing";
    case "cancelled":
      return run.steps.at(-1)?.action.name === "finish";
    case "running":
      return false;
  }
}

function EndingRow({ run }: { run: Run }) {
  const row = endingRow(run);
  if (!row) return null;
  return (
    <li className={`step ${row.state}`}>
      <span className="step-icon">
        <Icon name={row.icon} size={13} />
      </span>
      <div className="step-body">
        <p>{row.label}</p>
      </div>
    </li>
  );
}

function stepState(step: Step): string {
  if (step.status === "failed") return "is-failed";
  if (step.status === "pending") return "is-pending";
  return `is-done-${step.action.name}`;
}

function stepIcon(step: Step): IconName {
  if (step.status === "failed") return "cross";
  switch (step.action.name) {
    case "search":
      return "search";
    case "open_page":
      return "page";
    case "finish":
      return "check";
  }
}

// A Note is what the Agent chose to keep from a Step's result, so it arrives with the
// next Action (ADR 0005) and is shown under the Step it is about.
function StepNote({ note }: { note: string | undefined }) {
  if (!note) return null;
  return (
    <p className="step-note">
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
    <span>
      {`Step ${run.steps.length} of ${maxSteps}`}
      {pages > 0 && ` · Page ${pages} of ${maxPages}`}
    </span>
  );
}

// When the Run last made progress: its latest Step started or finished, or the
// Run itself was created while the Agent decides on the first Action.
function lastProgressAt(run: Run): number {
  const last = run.steps.at(-1);
  if (!last) return run.createdAt;
  return last.status === "pending" ? last.startedAt : last.finishedAt;
}

// Whether `ms` have passed since `since`, updated once they have.
function useHasPassed(since: number, ms: number): boolean {
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    const wait = since + ms - Date.now();
    if (wait <= 0) {
      setNow(Date.now());
      return;
    }
    const timer = setTimeout(() => setNow(Date.now()), wait);
    return () => clearTimeout(timer);
  }, [since, ms]);

  return now - since >= ms;
}

function SlowStepMessage({ run }: { run: Run }) {
  if (!useHasPassed(lastProgressAt(run), SLOW_STEP_MS)) return null;
  return (
    <p className="notice warning">
      Taking longer than usual. You can wait or write the report now.
    </p>
  );
}

// A slow Report is not a frozen one: past the time writing usually takes for
// the Run's Agent, the panel says so and points at Cancel (ADR 0013).
function SlowWritingMessage({ run }: { run: RunOf<"writing"> }) {
  if (!useHasPassed(run.writingStartedAt, slowWritingMs(run.agent))) return null;
  return (
    <p className="notice">
      Still writing the report. This can take a couple of minutes. You can wait
      or cancel.
    </p>
  );
}

function stepLabel(step: Step): ReactNode {
  switch (step.action.name) {
    case "search":
      return `Searching: ${step.action.query}`;
    case "open_page": {
      // The page's title is only known once it has been read; until then the
      // URL is shown.
      const title = pageOf(step)?.title;
      if (title !== undefined) return `Reading: ${title}`;
      return (
        <>
          {"Reading: "}
          <span className="step-url">{withUrlBreaks(step.action.url)}</span>
        </>
      );
    }
    case "finish":
      return "Finished researching";
  }
}

// Lets a URL wrap after the characters that end its parts (/, ?, &, #, =)
// rather than mid-word. <wbr> adds break points without changing the text.
function withUrlBreaks(url: string): ReactNode[] {
  return url
    .split(/(?<=[/?&#=])/)
    .flatMap((part, index) => (index === 0 ? [part] : [<wbr key={index} />, part]));
}
