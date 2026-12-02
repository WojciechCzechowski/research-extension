# Storage is the single source of truth; the UI is a view of it

Only the service worker writes **Runs**, one `chrome.storage.local` key per **Run** plus an index for the history list (with `unlimitedStorage`). The side panel and the full-report page read a **Run** by id and update from `chrome.storage.onChanged`. Commands (`start`, `cancel`, `resume`) go one way via `runtime.sendMessage`. There is no content script: pages are parsed in an offscreen document, and the tab fallback injects extraction once with `scripting.executeScript`. Closing or reopening the panel loses nothing, because there is no connection to lose. Report writes during streaming are throttled (about every 150 ms). (Since ADR 0013 the Report is not saved while it streams: it is saved once, when complete.)

## Considered Options

- **Long-lived two-way ports between the panel, the service worker and a content script** (an earlier sketch of this design). Every view then has to rebuild its state after reconnecting, and the service worker has to know who is listening.
- **IndexedDB.** Better for large or queried data, but it has no change notifications across extension contexts, so we would build our own on top of BroadcastChannel.
