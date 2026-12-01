# Steps are saved before they run and simply run again after a crash

A **Step** is saved as `pending` before its **Action** is carried out and updated with its result afterwards. When the service worker restarts, any `pending` **Step** is carried out again, and an interrupted report-writing step starts over. This is safe only because every **Action** reads and none has side effects (see ADR 0003): searching or reading a page twice is harmless. While a **Run** is active, a recurring `chrome.alarms` alarm wakes a stopped service worker so it can continue. After a browser restart the **Run** is not continued automatically; it is marked `interrupted` and the user can resume it.

## Consequences

Adding an **Action** with side effects (clicking, submitting a form) would break this design: it would need exactly-once execution, for example an idempotency key checked before acting.
