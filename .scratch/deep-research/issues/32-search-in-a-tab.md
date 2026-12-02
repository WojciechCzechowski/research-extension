# 32: Search in a tab

**What to build:** DuckDuckGo now answers the extension's cookie-less search fetch with a bot check (HTTP 202 and its "anomaly" page) on every network, so every search fails with `search_unavailable`, while the same results page opened in a normal browser tab shows results. A search is now done the way a person does it: the results page is opened in an inactive tab inside the collapsed "Research" group (the same group the tab fallback uses for pages, ADR 0002), the rendered page is read and turned into search results by the existing results parser, and the tab is closed. Nothing else about the Run changes: the Action contract, the "only URLs from search results" guardrail and page reading stay as they are. A results page that is still a bot check fails the Step with `search_unavailable`, as today; nothing tries to solve or get past a challenge. A fallback search engine is a separate ticket, written only if dry runs after this one still hit bot checks.

**Blocked by:** None (can start immediately)

**Status:** done

- [x] In own-key mode, each search opens the results page in an inactive tab in the "Research" group, reads its results and closes the tab, also when the search fails or times out
- [x] The results are the same shape as today (title, URL, snippet), capped at the same number
- [x] A bot-check results page fails the Step with `search_unavailable`; no retry tries to get past it
- [x] The search timeout covers opening and rendering a tab; a search that runs out of time fails the Step, not the Run
- [x] Excluded domains and the tab-group clean-up behave as they do for pages
- [x] Mock mode is unchanged
- [x] Seam 1 tests for the search path, with the browser faked as the tab fallback's tests do
- [x] ADR 0002/0003 updated: searches run in a tab, and the search tab carries the user's DuckDuckGo cookies; README updated (how it is split, "Shortcuts taken", privacy)
- [x] Manual: a dry run of the demo question in Chrome with your own key ends with a Report
