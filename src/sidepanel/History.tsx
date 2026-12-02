import { useEffect, useState } from 'react';
import { historyOf, type HistoryEntry } from '../shared/history';
import type { Run } from '../shared/run';

// The History section reads the whole storage area, because the index names
// the Runs and each Run is its own key (ADR 0007). It follows every change.
function useHistory(): HistoryEntry[] {
  const [entries, setEntries] = useState<HistoryEntry[]>([]);

  useEffect(() => {
    let current = true;
    const refresh = () =>
      chrome.storage.local
        .get(null)
        .then((items) => {
          if (current) setEntries(historyOf(items));
        })
        .catch((error: unknown) => console.error('Could not read history', error));
    const onChanged = (_: unknown, areaName: chrome.storage.AreaName) => {
      if (areaName === 'local') void refresh();
    };
    chrome.storage.onChanged.addListener(onChanged);
    void refresh();
    return () => {
      current = false;
      chrome.storage.onChanged.removeListener(onChanged);
    };
  }, []);

  return entries;
}

const statusDisplay: Record<Run['status'], { icon: string; text: string }> = {
  running: { icon: '…', text: 'Researching' },
  writing: { icon: '…', text: 'Writing report' },
  done: { icon: '✓', text: 'Done' },
  cancelled: { icon: '–', text: 'Cancelled' },
  failed: { icon: '✕', text: 'Failed' },
  interrupted: { icon: '!', text: 'Interrupted' },
  paused: { icon: '…', text: 'Paused' },
};

const dateFormat = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' });

export function History({
  openedId,
  onOpen,
}: {
  openedId: string | undefined;
  onOpen: (id: string) => void;
}) {
  const entries = useHistory();
  return (
    <section aria-labelledby="history-heading">
      <h2 id="history-heading">History</h2>
      {entries.length === 0 ? (
        <p>No past Runs yet.</p>
      ) : (
        <ul aria-label="Past Runs">
          {entries.map((entry) =>
            entry.damaged ? (
              <li key={entry.id}>This run can't be displayed</li>
            ) : (
              <li key={entry.id}>
                <button
                  type="button"
                  onClick={() => onOpen(entry.id)}
                  aria-current={entry.id === openedId ? 'true' : undefined}
                >
                  {entry.run.question}
                </button>
                <p>
                  <span aria-hidden="true">{statusDisplay[entry.run.status].icon} </span>
                  {statusDisplay[entry.run.status].text} ·{' '}
                  <time dateTime={new Date(entry.run.createdAt).toISOString()}>
                    {dateFormat.format(entry.run.createdAt)}
                  </time>
                </p>
              </li>
            ),
          )}
        </ul>
      )}
    </section>
  );
}
