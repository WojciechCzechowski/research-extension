# Searches open the results page in a tab, the way a person searches

A search used to fetch DuckDuckGo's HTML results page from the service worker without cookies. DuckDuckGo now answers that fetch with a bot check (HTTP 202 and its "anomaly" page) on every network, while the same page opened in a normal tab shows results. So a search opens the results page in an inactive tab in the collapsed "Research" group, the same tab handling the page fallback uses (ADR 0002), reads the rendered HTML and closes the tab. The existing results parser in the offscreen document turns that HTML into results. The extension researches the way a person browses, and this keeps it that way.

## Considered Options

- **Fetch the results page without cookies.** What we did until DuckDuckGo started answering every such fetch with a bot check. Dropped because every search failed.
- **Wikipedia's search API only.** Keyless and reliable, but it narrows research to one encyclopedia, which is not how a person researches.
- **Anthropic's server-side web search tool.** Reliable, but the search would happen on Anthropic's servers instead of in the user's browser, which drifts from the idea of the extension.
- **A second search engine as a fallback.** Not now. It becomes its own ticket only if dry runs still hit bot checks after this change.

## Consequences

- **The search tab carries the user's DuckDuckGo cookies**, unlike page fetches (ADR 0003), because it is an ordinary tab. DuckDuckGo has no account to be logged in to, so this exposes the user's DuckDuckGo settings (region, safe search) and whatever DuckDuckGo keeps in its cookies, not a logged-in session. Searches also appear in the browser's history, as the page fallback's tabs already do.
- **A bot check still fails the Step** with `search_unavailable`. Nothing tries to solve or get past it: no retries, no changed headers.
- **The tab rules are the page fallback's:** the tab is always closed, also on a failure or a timeout; an Excluded domain (or a redirect to one) is never read; and the "Research" group is removed when the Run ends.
- **A search is slower** (a tab to open and render) and its timeout covers that: 20 s for the Step, with the tab's own 15 s inside it (ADR 0012).
