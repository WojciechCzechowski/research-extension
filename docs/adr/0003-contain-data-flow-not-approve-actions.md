# A read-only agent is protected by limiting where data goes, not by asking the user to approve actions

The **Agent** reads untrusted pages, so any page can carry an indirect prompt injection: text written to look like instructions to the model. Because this agent only searches and opens pages, the harm an injection can do is leak data (for example, by getting the **Agent** to open a URL that carries what it has read), not cause side effects. So we use three layers: (1) pages are fetched without the user's cookies, and **Excluded domains** never get a rendered tab. The one tab that carries the user's cookies by design is the search results page on DuckDuckGo, which has no account to be logged in to (ADR 0014); (2) an `open` **Action** may only target a URL that came from a search result in the same **Run**, and anything else fails the **Step** with `url_not_allowed`; (3) page text is wrapped in delimiters and marked as untrusted in the prompt. The third layer is weak on its own and isn't relied on.

## Considered Options

- **Human-in-the-loop approval for each Action.** The right control for an agent that acts (clicks, submits forms, buys things), where the harm is a side effect. For a read-only agent it would mean approving every page opened, dozens per **Run**, which trains the user to click "Allow" without reading. It comes back as soon as an **Action** with side effects is added.

## Consequences

The check in layer (2) is an allow list built during the **Run**, not a block list: only **Discovered URLs** can be opened, and the extension's code enforces it, not the prompt. URLs are compared after dropping the fragment and lowercasing the host, but the query string must match exactly, since that is where leaked data would travel. The **Agent** can't follow links found on pages, because a hostile page can link to a domain the attacker controls. To reach a cited source it has to search for it.
