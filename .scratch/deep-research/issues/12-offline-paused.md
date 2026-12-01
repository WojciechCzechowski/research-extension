# 12: Offline → paused → automatic continue

**What to build:** When the user goes offline, the Run pauses. When they are back online it continues on its own from the phase it was in. A paused Run can still be cancelled.

**Blocked by:** 09 (Recovery)

**Status:** ready-for-agent

- [ ] The Network interface reports online/offline; tests use a toggleable fake
- [ ] Going offline moves a `running` or `writing` Run to `paused`; the panel says so in text
- [ ] Back online (checked on the keep-alive alarm) returns the Run to its recorded phase
- [ ] Cancel works from `paused`
- [ ] Seam 1 test: offline then back online, in both phases
