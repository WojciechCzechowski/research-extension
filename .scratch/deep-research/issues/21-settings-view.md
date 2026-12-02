# 21: Settings as its own view in the side panel

**What to build:** Settings stop being a section at the bottom of the side panel's single scroll. A gear button in the panel header opens a Settings view that replaces the research view; a Back button returns to it. The panel shows research or settings, never both. Settings stay inside the side panel (not a Chrome options page), as SPEC.md lists them as a side-panel section, a reviewer switches Mock scenario between Runs, and an invalid key is reported next to the key field.

**Blocked by:** 11 (Panel accessibility), 13 (Settings), 17 (History)

**Status:** ready-for-agent

- [x] A gear button in the panel header, with the accessible name "Settings", opens the Settings view; the research view (question, Step list, Report, History) is not rendered while it is open
- [x] The Settings view has a heading and a "Back" button; Back returns to the research view
- [x] Focus moves to the Settings heading when the view opens and back to the gear button when it closes
- [x] A Run in progress keeps going while Settings is open; returning shows its current state
- [x] Above the question, a one-line summary shows what the next Run will use: the mode, and the Mock scenario (Mock mode) or the model (own-key mode)
- [x] An invalid-key problem reported during a Run is still shown next to the key field, and the research view tells the user to open Settings to fix it
- [x] The Settings view keeps its own error boundary
- [x] Seam 2 tests: opening and closing the view, focus moves, the summary line in both modes, a Run continuing while Settings is open; axe runs on the Settings view on its own
- [x] SPEC.md updated where it describes the side-panel sections
