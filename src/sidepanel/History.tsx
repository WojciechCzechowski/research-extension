import { useEffect, useState } from "react";
import { historyOf, type HistoryEntry } from "../shared/history";
import { isRunIndex, RUN_INDEX_KEY, runKey, type Run } from "../shared/run";

// The History section reads the index and the Runs it names, and refreshes
// only when one of those keys changes (ADR 0007). Undefined while reading;
// null if storage could not be read.
function useHistory(): HistoryEntry[] | null | undefined {
  const [entries, setEntries] = useState<HistoryEntry[] | null>();

  useEffect(() => {
    let current = true;
    const refresh = async () => {
      try {
        const { [RUN_INDEX_KEY]: index } =
          await chrome.storage.local.get(RUN_INDEX_KEY);
        const ids = isRunIndex(index) ? index : [];
        const runs = ids.length
          ? await chrome.storage.local.get(ids.map(runKey))
          : {};
        if (current) setEntries(historyOf({ [RUN_INDEX_KEY]: index, ...runs }));
      } catch (error) {
        console.error("Could not read history", error);
        if (current) setEntries(null);
      }
    };
    const onChanged = (
      changes: Record<string, chrome.storage.StorageChange>,
      areaName: chrome.storage.AreaName,
    ) => {
      if (areaName === "local" && Object.keys(changes).some(isRunKey))
        void refresh();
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

const isRunKey = (key: string) =>
  key === RUN_INDEX_KEY || key.startsWith("run:");

const statusDisplay: Record<Run["status"], { icon: string; text: string }> = {
  running: { icon: "…", text: "Researching" },
  writing: { icon: "…", text: "Writing report" },
  done: { icon: "✓", text: "Done" },
  cancelled: { icon: "–", text: "Cancelled" },
  failed: { icon: "✕", text: "Failed" },
  interrupted: { icon: "!", text: "Interrupted" },
  paused: { icon: "…", text: "Paused" },
};

const dateFormat = new Intl.DateTimeFormat(undefined, {
  dateStyle: "medium",
  timeStyle: "short",
});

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
      {entries === null ? (
        <p>History could not be read. Reload the panel to try again.</p>
      ) : entries === undefined || entries.length === 0 ? (
        <p>{entries === undefined ? "Loading…" : "No past Runs yet."}</p>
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
                  aria-current={entry.id === openedId ? "true" : undefined}
                >
                  {entry.run.question}
                </button>
                <p>
                  <span aria-hidden="true">
                    {statusDisplay[entry.run.status].icon}{" "}
                  </span>
                  {statusDisplay[entry.run.status].text} ·{" "}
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
