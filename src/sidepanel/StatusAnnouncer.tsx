import { useEffect, useRef, useState } from "react";
import { RUN_INDEX_KEY, isRunIndex, type Run } from "../shared/run";
import { isLimits, LIMITS_KEY, limitsOf } from "../shared/settings";
import { sourcesOf } from "../shared/sources";
import { useStoredValue } from "../shared/useStoredValue";

// The shortest gap between two announcements (ADR 0011).
export const ANNOUNCE_INTERVAL_MS = 3_000;

// The short phase of a Run a screen-reader user hears about, or nothing when
// there is nothing to say. A failure is not a phase: it is a `role="alert"`.
export function phaseOf(run: Run, maxPages: number): string | undefined {
  switch (run.status) {
    case "running": {
      const action = run.steps.at(-1)?.action;
      if (action?.name === "open_page") {
        const page = run.steps.filter(
          (step) => step.action.name === "open_page",
        ).length;
        return `Reading page ${page} of ${maxPages}`;
      }
      if (action?.name === "finish") return "Writing report";
      return "Searching";
    }
    case "writing":
      return "Writing report";
    case "done": {
      const count = sourcesOf(run).length;
      return `Report ready, ${count} ${count === 1 ? "source" : "sources"}`;
    }
    case "cancelled":
      return "Run cancelled";
    case "interrupted":
      return "Run interrupted";
    case "paused":
      return "Paused, waiting for the network";
    case "failed":
      return undefined;
  }
}

// One visually hidden polite status region for the latest Run's phase changes
// (ADR 0011). Changes closer together than ANNOUNCE_INTERVAL_MS are held back,
// and only the newest of them is announced, so the user is never flooded.
// Where a Run already was when the panel opened is not news, so it is not
// announced; a Run started after that is announced from its first phase.
export function StatusAnnouncer({ run }: { run: Run | undefined }) {
  const maxPages = limitsOf(useStoredValue(LIMITS_KEY, isLimits)).maxPages;
  const phase = run && phaseOf(run, maxPages);
  const [announced, setAnnounced] = useState("");
  const lastAt = useRef(-Infinity);
  // The Run that was latest when the panel opened; `null` when there was none.
  const [openedWith, setOpenedWith] = useState<string | null>();
  // What the user already knows: the Run and its phase last seen.
  const known = useRef<{ runId: string; phase: string | undefined }>(undefined);

  useEffect(() => {
    let current = true;
    chrome.storage.local
      .get(RUN_INDEX_KEY)
      .then((items) => {
        const index = items[RUN_INDEX_KEY];
        if (current) setOpenedWith(isRunIndex(index) ? (index.at(-1) ?? null) : null);
      })
      .catch(() => current && setOpenedWith(null));
    return () => {
      current = false;
    };
  }, []);

  const runId = run?.id;
  // The phase waiting to be announced, if any.
  const [pending, setPending] = useState<string>();

  useEffect(() => {
    if (runId === undefined || openedWith === undefined) return;
    const previous = known.current;
    known.current = { runId, phase };
    const isNews =
      previous?.runId === runId
        ? previous.phase !== phase
        : runId !== openedWith;
    // A held-back phase that is no longer true is dropped, even when the new
    // one (a failure) has nothing to say.
    if (isNews) setPending(phase);
  }, [runId, phase, openedWith]);

  useEffect(() => {
    if (pending === undefined) return;
    const announce = () => {
      lastAt.current = Date.now();
      setAnnounced(pending);
      setPending(undefined);
    };
    const wait = lastAt.current + ANNOUNCE_INTERVAL_MS - Date.now();
    if (wait <= 0) {
      announce();
      return;
    }
    const timer = setTimeout(announce, wait);
    return () => clearTimeout(timer);
  }, [pending]);

  return (
    <div role="status" className="visually-hidden">
      {announced}
    </div>
  );
}
