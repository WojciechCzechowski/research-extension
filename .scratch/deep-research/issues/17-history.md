# 17: History list and reopening past Runs

**What to build:** The user sees a list of past Runs with question, status and date, and can reopen any of them to see its Steps and Report. A damaged or outdated saved Run shows as "This run can't be displayed" without breaking the rest of the list.

**Blocked by:** 05 (Streaming Report)

**Status:** ready-for-agent

- [ ] History list from the Store index, newest first, with question, status (icon and text) and date
- [ ] Opening a past Run shows its Steps and Report in the panel
- [ ] A Run that fails validation on read (bad shape or old `schemaVersion`) is listed as "This run can't be displayed"; the rest of the list renders
- [ ] Seam 1 test: a corrupt stored Run; Seam 2 tests: list rendering, reopening, the damaged entry
