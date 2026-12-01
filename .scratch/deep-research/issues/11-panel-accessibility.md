# 11: Panel-wide accessibility work

**What to build:** A screen-reader user hears short phase updates without being flooded, hears the Report announced once when ready, and is never pulled away by focus moves. A keyboard user can open the panel with a shortcut and start a Run with Cmd/Ctrl+Enter. A half-typed question survives the panel closing. This is the Phase 1 checkpoint (ADR 0011).

**Blocked by:** 05 (Streaming Report)

**Status:** ready-for-agent

- [ ] Step list is `role="log"` that does not announce; one visually hidden polite status region announces short phase changes ("Searching", "Reading page 3 of 8", "Writing report") at most once every ~3s
- [ ] The Report is announced once when ready ("Report ready, 6 sources"); a "Go to report" control is offered; focus is never moved automatically
- [ ] Cmd/Ctrl+Enter in the question field starts a Run; a `commands` shortcut opens the side panel
- [ ] The question draft is saved to `chrome.storage.session` as the user types and restored on reopen
- [ ] Spinners and typing animations are off under `prefers-reduced-motion`
- [ ] AA contrast in light and dark mode; visible `:focus-visible` ring; reflow at 200% zoom in a ~360px panel; targets at least 24×24px
- [ ] Seam 2 tests check announcements via the status region; axe passes on the Step list, Report and settings
- [ ] Manual checkpoint: keyboard-only pass and VoiceOver pass over one full mock Run
