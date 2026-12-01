# 15: Real Web: DuckDuckGo search and fetch-plus-offscreen extraction

**What to build:** In own-key mode the Run searches the real web and reads real pages without the user's cookies and without touching their tabs. A real Run works and survives the service worker being stopped (the Phase 2 checkpoint).

**Blocked by:** 04 (Happy-path fake web), 10 (Timeouts, retries)

**Status:** ready-for-agent

- [ ] Real `search(query)` parses DuckDuckGo HTML results into ranked results (title, URL, snippet); failure → `search_unavailable`, the Agent is told, and it either finishes with what it has or the Run fails as retryable (no fallback provider, by design)
- [ ] Real `readPage(url)` fetches with `credentials: "omit"` and extracts with Readability in an offscreen document (this ticket adds the offscreen entry and the `offscreen` permission)
- [ ] Typed failures: `page_blocked`, `page_timeout`, `extraction_empty`
- [ ] Host permissions for fetching arbitrary pages are declared; no content script
- [ ] Tests for result parsing and failure mapping using saved HTML samples
- [ ] Manual checkpoint: a real own-key Run completes; stopping the service worker mid-Run does not lose it
