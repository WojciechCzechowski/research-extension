# 31: No "New research" while a Run is active

**What to build:** "New research" opened a composer whose Start was disabled while a Run was active, a dead end. Only one Run can be active (ADR 0008), and the active Run already offers what can be done (Write report now, Cancel Run), so the button is not shown while a Run is active and appears once it ends. A composer already open with a half-typed question (e.g. a stopped Run resumed instead of starting the typed one) keeps its disabled Start and the visible reason.

**Blocked by:** 28

**Status:** done

- [x] "New research" is not shown while the latest Run is `running`, `writing` or `paused`
- [x] It appears once the Run is done, cancelled, failed or interrupted
- [x] A composer open with a draft during an active Run still shows Start disabled with its reason
- [x] Seam 2 tests
