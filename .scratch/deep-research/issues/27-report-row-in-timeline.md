# 27: The Report's own row in the Step timeline

**What to build:** The Step timeline ends at `finish` ("Finished researching"), so a Run cancelled while its Report was written reads as "Cancelled" above a green "Finished researching", as if the Run had succeeded. Once research has finished, the timeline gets one more row for writing the Report, derived from the Run's status. It is not a Step: it is not counted in "n Steps" and carries no Note.

**Blocked by:** none

**Status:** ready-for-agent

- [ ] The row is shown only when the last Step is `finish`
- [ ] `writing` and `paused`: "Writing the report…" with the pending icon
- [ ] `done`: "Report written" with the check icon
- [ ] `cancelled`: "Cancelled while writing the report", neutral
- [ ] `failed`: "The report could not be written" with the cross icon
- [ ] `interrupted`: "Writing the report stopped", warning
- [ ] The summary still counts only Steps
- [ ] Seam 2 tests: the row for each status; no row before `finish`
