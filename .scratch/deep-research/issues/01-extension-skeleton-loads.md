# 01: Extension skeleton loads and round-trips a command through storage

**What to build:** A reviewer can build the project, load it unpacked in Chrome 116+, open the side panel from the toolbar, press a button, and see the panel update. The button sends a one-way command to the service worker, the service worker writes to `chrome.storage.local`, and the panel re-renders from `chrome.storage.onChanged`. This proves the build pipeline and the messaging pattern from ADR 0007 before any domain code exists. It isolates the riskiest setup work: a plain multi-entry Vite config with no extension build plugin, producing a valid MV3 bundle.

**Blocked by:** None (can start immediately)

**Status:** ready-for-agent

- [ ] TypeScript + React + Vite project using only the approved dependencies in SPEC.md
- [ ] Plain multi-entry Vite config builds the side panel and service worker (module) entries; offscreen document and full-report page entries are NOT added yet (tickets 15 and 18 add them)
- [ ] Manifest V3 with `minimum_chrome_version` 116 and the side panel wired to open from the toolbar action; only the permissions this ticket needs are declared (later tickets add theirs)
- [ ] The side panel sends a one-way command; the service worker is the only writer to storage; the panel updates only from `chrome.storage.onChanged` (no request/response messaging)
- [ ] Vitest runs (with jsdom and Testing Library available) and a trivial test passes
- [ ] `npm run build` output loads unpacked in Chrome without errors; the round-trip works by hand
- [ ] Scripts for build, dev/watch, test and type-check are documented in a short section of the README
