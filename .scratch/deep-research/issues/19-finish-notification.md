# 19: Notification when a Run finishes with the panel closed

**What to build:** When a Run ends (done, failed, or stopped at a limit) while the side panel is closed, the browser shows a notification so the user knows to come back. *Second item to cut if time runs short.*

**Blocked by:** 05 (Streaming Report)

**Status:** ready-for-agent

- [ ] A notification is shown only when the panel is closed at the moment the Run ends
- [ ] The text says how the Run ended in plain language
- [ ] Clicking the notification opens the side panel
- [ ] Seam 1 test with a fake notifier: shown when the panel is closed, not shown when it is open
