import { useEffect, useRef, useState } from "react";
import { historyOf, type HistoryEntry } from "../shared/history";
import { Icon } from "./Icon";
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

const statusDisplay: Record<
  Run["status"],
  { icon: string; text: string; tone: string }
> = {
  running: { icon: "…", text: "Researching", tone: "active" },
  writing: { icon: "…", text: "Writing report", tone: "active" },
  done: { icon: "✓", text: "Done", tone: "success" },
  cancelled: { icon: "–", text: "Cancelled", tone: "" },
  failed: { icon: "✕", text: "Failed", tone: "danger" },
  interrupted: { icon: "!", text: "Interrupted", tone: "warning" },
  paused: { icon: "…", text: "Paused", tone: "warning" },
};

const dateFormat = new Intl.DateTimeFormat(undefined, {
  dateStyle: "medium",
  timeStyle: "short",
});

// The History view replaces the research view in the panel (ticket 22), like
// Settings: its heading takes focus when it opens, and Back returns.
export function History({
  openedId,
  onOpen,
  onBack,
}: {
  openedId: string | undefined;
  onOpen: (id: string) => void;
  onBack: () => void;
}) {
  const entries = useHistory();
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => heading.current?.focus(), []);
  return (
    <section aria-labelledby="history-heading" className="view">
      <div className="view-header">
        <button
          type="button"
          aria-label="Back"
          className="icon-button"
          onClick={onBack}
        >
          <Icon name="back" />
        </button>
        <h2 id="history-heading" ref={heading} tabIndex={-1}>
          History
        </h2>
      </div>
      {entries === null ? (
        <p className="notice danger">
          History could not be read. Reload the panel to try again.
        </p>
      ) : entries === undefined || entries.length === 0 ? (
        <p className="hint empty-state">
          {entries === undefined ? "Loading…" : "No past Runs yet."}
        </p>
      ) : (
        <ul aria-label="Past Runs" className="history-list">
          {entries.map((entry) =>
            entry.damaged ? (
              <li key={entry.id} className="history-item is-damaged">
                This run can't be displayed
              </li>
            ) : (
              <li key={entry.id} className="history-item">
                <button
                  type="button"
                  className="history-entry"
                  onClick={() => onOpen(entry.id)}
                  aria-current={entry.id === openedId ? "true" : undefined}
                >
                  {entry.run.question}
                </button>
                <p className="history-meta">
                  <span
                    className={`badge ${statusDisplay[entry.run.status].tone}`}
                  >
                    <span aria-hidden="true">
                      {statusDisplay[entry.run.status].icon}{" "}
                    </span>
                    {statusDisplay[entry.run.status].text}
                  </span>
                  <span aria-hidden="true">·</span>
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
