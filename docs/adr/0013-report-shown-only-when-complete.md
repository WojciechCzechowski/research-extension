# The Report is streamed from the model but shown only when it is complete

Amends ADR 0004 (how the **Report** reaches the user) and ADR 0011 (what the Report region holds while it is written).

The **Report** is still written by a separate streamed call after `finish` (ADR 0004), but the stream now stays inside the engine. The engine collects the text in memory and saves the Report once, with `reportComplete`, so a **Run** in `writing` has no Report in the Store and a Run in `done` always has a complete one. The side panel keeps the **Step** list open while the Report is written, with one quiet line where the Report will go ("Writing report from 6 sources…"). At `done`, the Step list folds and the whole Report appears in a single change. No partial Report is ever shown, not even after Cancel: "Write report now" is the way to get a Report from research gathered so far, and every other way out of `writing` can be resumed, which writes the Report again from the start.

Streaming the Report into the panel made the text jump around: the Step list folded the moment writing began, and the Report grew and was parsed again every ~150 ms, so lines turned into headings and `[3` turned into a **Citation** after they had already been read. Screen-reader users already got the Report only once it was ready (ADR 0011); now sighted users do too.

The model's output is still streamed, because the engine needs it to notice a stalled stream: no text for ~30s fails the Run as retryable (ADR 0012).

A slow Report is not a frozen one. The Run records which **Agent** wrote it (the Mock scenario, or the model in own-key mode) and when writing started, and the panel says "Still writing the report. This can take a couple of minutes. You can wait or cancel." once writing has gone on longer than is usual for that model. Thresholds are per model because a large model writes a long Report much more slowly than a small one; a single threshold would either fire on every Opus Run or stay silent while Haiku hangs.

## Considered Options

- **Keep streaming into the panel and steady the layout.** Fold the Step list later and render only complete blocks. Less movement, but the Report still grows under the reader, and a half-written Report can still be read as if it were finished.
- **No streaming at all: one blocking call.** Simpler on the wire, but the engine could only notice a stall with one long timeout over the whole call.
- **Keep saving drafts but don't show them.** No engine change and room for a live word count or a partial Report on Cancel later, but it keeps the throttling and save queue for data nothing reads.
- **Show the partial Report after Cancel.** A cut-off Report has no conclusion and can cite Sources it never explained; a reader skimming it can't tell what is missing.

## Consequences

The engine loses the throttled draft saves and their queue. The Run schema changes (`agent` on every Run, `writingStartedAt` on `writing`, no `report` until `done`), so `schemaVersion` goes to 2 without a migration: Runs saved by earlier builds are listed as damaged. History and the full-report page can now say which model wrote a Report.
