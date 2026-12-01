# 06: Write report now, Cancel, limits, one active Run

**What to build:** The user can stop the research early with "Write report now" and get a Report from what has been gathered, or cancel the Run after confirming in a dialog. A Run that reaches its step, page or time limit still produces a Report that says it stopped at a limit. While a Run is active, Start is disabled with the reason shown.

**Blocked by:** 03 (Full Run lifecycle), 04 (Happy-path fake web)

**Status:** ready-for-agent

- [ ] `writeNow` and `cancel` commands sent one way from the UI
- [ ] "Write report now" moves a `running` Run to `writing`
- [ ] Cancel asks for confirmation in a native `<dialog>` (it discards the research); confirmed Cancel moves the Run to `cancelled`
- [ ] Step, page and whole-Run time limits move the Run to `writing`; the Report states it stopped at a limit
- [ ] Start is disabled while a Run is active, with the reason shown as text
- [ ] Seam 1 tests: write-now, cancel, each limit; Seam 2 test: Start disabled with reason, commands sent
