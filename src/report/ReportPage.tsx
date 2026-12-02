import { useEffect, useState } from 'react';
import { isRun, runKey, type Run } from '../shared/run';
import { useStoredValue } from '../shared/useStoredValue';
import { Icon } from '../sidepanel/Icon';
import { Report } from '../sidepanel/Report';
import { markdownFileName, reportToMarkdown } from './reportMarkdown';

// The Report full-width, for reading, saving as PDF through the browser's
// print dialog, and downloading as Markdown. Like the panel it is a view of
// storage (ADR 0007): it reads the Run by id and follows it as it is saved.
export function ReportPage({ runId }: { runId: string | null }) {
  const run = useStoredValue(runId === null ? undefined : runKey(runId), isRun);

  // The tab, and the PDF's file name, are named after the question.
  useEffect(() => {
    document.title = run ? `${run.question} – Claude Research` : 'Claude Research report';
  }, [run]);

  return (
    <main>
      <h1 className="app-title">
        <Icon name="logo" />
        Claude Research
      </h1>
      {run === undefined ? <NotFound /> : <RunReport run={run} />}
    </main>
  );
}

function NotFound() {
  return (
    <p role="status">
      This Run could not be found. It may still be loading, or it may have been deleted.
    </p>
  );
}

function RunReport({ run }: { run: Run }) {
  if (run.status !== 'writing' && run.status !== 'done') {
    return (
      <>
        <p className="report-question">{run.question}</p>
        <p role="status" className="hint">This Run has no Report to show.</p>
      </>
    );
  }
  // The Report appears once it is complete, never in part (ADR 0013).
  return (
    <>
      <p className="report-question">{run.question}</p>
      {run.status === 'writing' ? (
        <p role="status" className="badge active">Writing report…</p>
      ) : (
        <>
          <Actions run={run} />
          <Report run={run} />
        </>
      )}
    </>
  );
}

function Actions({ run }: { run: Extract<Run, { status: 'done' }> }) {
  const [failed, setFailed] = useState(false);
  const download = () => {
    try {
      const url = URL.createObjectURL(
        new Blob([reportToMarkdown(run)], { type: 'text/markdown;charset=utf-8' }),
      );
      const link = document.createElement('a');
      link.href = url;
      link.download = markdownFileName(run.question);
      link.click();
      URL.revokeObjectURL(url);
      setFailed(false);
    } catch (error) {
      console.error('Could not download the Report', error);
      setFailed(true);
    }
  };

  return (
    <div className="report-actions">
      <button type="button" className="button" onClick={() => window.print()}>
        Save as PDF
      </button>
      <button type="button" className="button" onClick={download}>
        Download Markdown
      </button>
      {failed && <p role="alert" className="notice danger">Could not download the Report as Markdown.</p>}
    </div>
  );
}
