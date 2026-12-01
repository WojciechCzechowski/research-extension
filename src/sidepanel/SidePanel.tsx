import { useState, type FormEvent } from 'react';
import { sendCommand } from '../shared/commands';
import {
  isActive,
  isRun,
  isRunIndex,
  pageOf,
  RUN_INDEX_KEY,
  runKey,
  type Run,
  type Step,
} from '../shared/run';
import { useStoredValue } from '../shared/useStoredValue';

// The side panel is a view of storage (ADR 0007): it sends one-way commands
// and renders the latest Run as the service worker saves it.
export function SidePanel() {
  const latestRunId = useStoredValue(RUN_INDEX_KEY, isRunIndex)?.at(-1);
  const run = useStoredValue(latestRunId === undefined ? undefined : runKey(latestRunId), isRun);
  const runIsActive = run !== undefined && isActive(run);

  return (
    <main>
      <h1>Deep Research</h1>
      <QuestionForm runIsActive={runIsActive} />
      {run && <RunView run={run} />}
    </main>
  );
}

function QuestionForm({ runIsActive }: { runIsActive: boolean }) {
  const [question, setQuestion] = useState('');
  const trimmed = question.trim();

  const start = (event: FormEvent) => {
    event.preventDefault();
    if (!trimmed || runIsActive) return;
    sendCommand({ type: 'start', question: trimmed });
  };

  return (
    <form onSubmit={start}>
      <label htmlFor="question">Research question</label>
      <textarea
        id="question"
        value={question}
        onChange={(event) => setQuestion(event.target.value)}
      />
      <button type="submit" disabled={!trimmed || runIsActive}>
        Start
      </button>
    </form>
  );
}

const statusText: Record<Run['status'], string> = {
  running: 'Researching…',
  writing: 'Writing report…',
  done: 'Done',
  cancelled: 'Cancelled',
  failed: 'Failed',
  interrupted: 'Interrupted',
  paused: 'Paused: waiting for the network…',
};

function RunView({ run }: { run: Run }) {
  return (
    <section aria-labelledby="run-question">
      <h2 id="run-question">{run.question}</h2>
      <p>{statusText[run.status]}</p>
      <ol aria-label="Steps">
        {run.steps.map((step, index) => (
          <li key={index}>{stepLabel(step)}</li>
        ))}
      </ol>
      {run.status === 'done' && (
        <section aria-labelledby="report-heading">
          <h2 id="report-heading">Report</h2>
          <p style={{ whiteSpace: 'pre-wrap' }}>{run.report}</p>
        </section>
      )}
    </section>
  );
}

function stepLabel(step: Step): string {
  switch (step.action.name) {
    case 'search':
      return `Searching: ${step.action.query}`;
    case 'open_page': {
      // The page's title is only known once it has been read.
      return `Reading: ${pageOf(step)?.title ?? step.action.url}`;
    }
    case 'finish':
      return 'Finished researching';
  }
}
