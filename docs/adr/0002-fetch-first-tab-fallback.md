# Pages are fetched first and rendered in a tab only as a fallback

To read a page, the extension fetches its HTML and extracts the readable text in an offscreen document (DOMParser + Readability). Only when the extracted text looks like an empty client-rendered shell (below a minimum length) does it render the page in a background tab and extract from the live DOM. Fetching is fast, invisible to the user and covers most research material, because articles, docs and server-rendered sites already have their text in the HTML. Client-rendered SPAs don't, and that is what the fallback is for.

## Considered Options

- **Always render in a background tab.** Handles every page, but is slow (2–10s per page, full ads and scripts), runs third-party code, can play audio or open popups, and clutters the user's tab strip.
- **Fetch only.** Simplest, but silently returns nothing for SPAs.

## Consequences

Fallback tabs are opened inactive inside a single collapsed tab group labelled "Research", which is removed when the **Run** ends, so the agent's browsing is visible but kept apart from the user's own tabs. Searches use the same tabs: the results page is always opened in one, never fetched (ADR 0014). The fallback is the first thing cut if time runs short; without it, SPA pages are recorded as failed **Steps** and the **Agent** moves on.
