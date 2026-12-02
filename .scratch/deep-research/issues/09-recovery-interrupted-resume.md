# 09: Recovery: pending Steps, keep-alive alarm, interrupted and Resume

**What to build:** A Run continues on its own after the browser stops the service worker. A Run interrupted by a browser restart waits with a Resume button instead of restarting silently, and Resume continues from the phase it stopped in (ADR 0006).

**Blocked by:** 03 (Full Run lifecycle)

**Status:** done (manual check pending)

- [x] Each Step is saved as `pending` before its Action runs, then updated with its result or failure
- [x] On service-worker start, `pending` Steps are run again; an interrupted report-writing step starts over
- [x] While a Run is active, a recurring alarm (~30s) wakes the service worker to continue it
- [x] On browser start, active Runs become `interrupted`; the panel shows a Resume button; the `resume` command continues from the recorded phase
- [x] Seam 1 tests: a second engine on the same Store continues a Run (including re-running a `pending` Step and restarting an interrupted report); browser start → `interrupted` → Resume
- [ ] Manual check: stop the service worker during a mock Run in `chrome://extensions` and see it continue
