# 22: UI polish: tokens, spacing, hierarchy and a History view

**What to build:** The side panel and full-report page get a real visual layer: design tokens, button variants, field layout and consistent spacing. History moves out of the research view's scroll into its own view, opened from the panel header like Settings. When a Run is finished, its Step list collapses so the Report leads. Markup and accessibility behaviour stay as they are, except where the layout changes.

**Blocked by:** 21 (Settings view)

**Status:** in progress

- [ ] Tokens on `:root` for spacing (4px scale), type scale, radius and colour, with light and dark values that keep AA contrast
- [ ] Button variants: primary (Start, Save), secondary, ghost (icon buttons, minor actions) and danger (Cancel Run, Discard); buttons in a row have a gap
- [ ] Fields: label above the control, full-width control, muted hint under it, error in the danger colour
- [ ] Panel header: a small app title with History and Settings icon buttons; Settings and History views show a Back button and their own heading
- [ ] History view: rows with the question, a status and the date; opening one shows it in the research view and moves focus to its question; Back returns focus to the History button
- [ ] Composer: a card with the question field, the next-Run summary, the shortcut hint and the Start button on one row
- [ ] Run card: the question as the view's title, a status badge with progress, the actions in one row
- [ ] Step list as a timeline with an icon per Step type; collapsed under a summary once the Run is no longer running
- [ ] Report and Sources with reading typography; the full-report page uses the same tokens
- [ ] Tests updated for the History view; axe passes on the History view
- [ ] SPEC.md updated where it describes the side-panel views
