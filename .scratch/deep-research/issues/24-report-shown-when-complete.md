# 24: Report shown only when complete

**What to build:** The Report no longer streams into the panel. While it is written, the Step list stays open and the Report section holds one line ("Writing report from 6 sources…"). When the Run is done, the Step list folds and the complete Report appears in the same change. The engine still streams from the Agent, to notice a stalled stream, but keeps the text in memory and saves it once. If writing takes longer than is usual for the Run's Agent, the panel says it is still writing and offers Cancel. See ADR 0013.

**Blocked by:** 23 (Limits grid and URL wrapping)

**Status:** to do

- [ ] Run schema at version 2, no migration: `agent` (`{ mode: 'mock', scenario }` or `{ mode: 'byok', model }`) on every Run, set at Start; `writingStartedAt` on `writing` and in `stoppedIn` for the writing phase, set on `finish` and again on resume into writing; no `report` on `writing`
- [ ] The engine collects the streamed Report in memory and saves it only with `reportComplete`; the throttled draft saves and their queue are removed; the ~30s silence timeout still fails the Run with `agent_timeout`
- [ ] The Step list stays open during `writing` and folds at `done`
- [ ] During `writing` the Report section keeps its heading, `lang` and `aria-busy` and holds only "Writing report from n sources…"; "Go to report" appears only at `done`
- [ ] `SLOW_WRITING_MS` per Agent in `limits.ts` (Mock short enough to demo; own-key per model, starting at Haiku ~45s, Sonnet ~90s, Opus ~150s, tuned against real Runs); past it, the panel shows "Still writing the report. This can take a couple of minutes. You can wait or cancel."
- [ ] The full-report page opened during `writing` shows "Writing report…" and the Report once done
- [ ] Runs from earlier builds are listed as damaged in History
- [ ] Seam 1 tests: no Report is saved before `done`; Cancel, failure, offline and restart during writing leave no Report; resume into writing sets a new `writingStartedAt`; a stalled stream still fails
- [ ] Seam 2 tests: the writing state (open Steps, placeholder line, no "Go to report"), the slow-writing message per Agent, and the fold plus Report at `done`; "Report ready, n sources" is still announced once
