# 30: Every stopped Run ends its timeline

**What to build:** Ticket 27 added a row only after a `finish` Step, so a Run cancelled during research still ended on its last Step, and a Report written after "Write report now" (which adds no `finish` Step) had no row. The timeline now ends with a row for how the Run stands, using the phase it reached (`writing`/`done`, or `stoppedIn.phase`) rather than the last Step.

**Blocked by:** 27

**Status:** done

- [x] Reached writing: the rows from ticket 27
- [x] During research: `cancelled` "Research cancelled", `failed` and `interrupted` "Research stopped"; no row while running or `paused` (the latest Step shows what is happening)
- [x] "Write report now" and limits show "Writing the report…" without a `finish` Step
- [x] Known gap: a `cancelled` Run keeps no phase, so one cancelled while writing after "Write report now" reads "Research cancelled"
- [x] Seam 2 tests for each case
