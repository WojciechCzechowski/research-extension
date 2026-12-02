# 29: Start right after the service worker wakes

**What to build:** When the service worker wakes (the browser stopped it while idle, or the keep-alive alarm fires), `continueActiveRun` claims the engine before it reads whether there is a Run to continue. A Start that arrives in that moment, often the message that woke it, was refused with "A Run is already active" though none was. Seen in Opera after Cancel; it can happen in Chrome too. Start and Resume now wait for that check. The panel also kept clearing the question on Start, so a refused Start lost it; the question now stays until its Run appears.

**Blocked by:** none

**Status:** done

- [x] `continueActiveRun` releases its claim before its check settles when there is nothing to continue; Start and Resume wait for the check
- [x] A Start during the check still fails when the check finds a Run to continue
- [x] The panel clears the question and its draft only once the new Run appears
- [x] Seam 1 tests: Start during the check with nothing to continue (fails without the fix); Start during the check with a Run to continue
- [x] Seam 2 test: the question stays until the Run appears
