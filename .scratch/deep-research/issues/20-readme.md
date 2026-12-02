# 20: README for reviewers

**What to build:** A reviewer opens the repository and, before any technical detail, understands the overall picture: how a person researches, and the agent loop as the same process. They then see why this lives in a browser, how the design is split, what the Action contract and Run lifecycle look like, how failures are handled, and which trade-offs were made, with links to the ADRs for the reasons. They can load the extension in Mock mode in under a minute by following it. The README describes only what the extension actually does at the time of writing.

**Blocked by:** 01–19 and 21. If ticket 16 (tab fallback) or 19 (notification) is cut, this ticket no longer waits for it.

**Status:** ready-for-agent

- [ ] Follows the README outline in SPEC.md ("Further Notes"), in that order, top-down: overall picture first, technical detail after
- [ ] Opens with the overall picture: how a person researches a question, then the agent loop as the same process, using the glossary vocabulary (Run, Agent, Action, Step, Note, Report, Source, Citation)
- [ ] "Why in the browser?" section: what the extension offers today (no server, so Runs, the key and the loop stay on the user's machine; pages fetched from the user's own browser and connection; real rendering through the tab fallback; working beside the user's tabs), then what is deliberately left out and why (current page as context, logged-in access, Actions with side effects)
- [ ] If the tab fallback was cut, "real rendering through the tab fallback" is removed from "Why in the browser?" and the fallback is listed under what would change for production
- [ ] A three-row table separating where Runs are stored, who holds the model key, and where the loop runs
- [ ] Mermaid architecture diagram (side panel, service worker Run engine, Store, Agent, Web, offscreen document) and a Mermaid state diagram that matches the lifecycle function's transitions exactly
- [ ] The Action contract: the three Actions with their arguments, the required `notes`, and that `finish` only ends research while the Report is a separate streamed call
- [ ] Error handling: Step failures vs Run failures, which are retryable, timeouts, the circuit breaker, `paused` and `interrupted`, and Resume
- [ ] Accessibility: the WCAG 2.2 AA target and the quiet-live-updates approach
- [ ] Trade-offs: client-side state, bring your own key, the mock adapter, search as the weakest link
- [ ] Links to every ADR in the decision records folder, each with a one-line summary
- [ ] "How I built this": built openly with Claude Code, including where the AI was overruled (the author supplies these examples; leave clearly marked placeholders if they aren't available)
- [ ] What would change for production: server-side loop, licensed search API, current page as context with its own privacy design
- [ ] Quick start: build, load unpacked in Chrome 116+, open the side panel, pick a Mock scenario, start a Run; plus how to switch to own-key mode. The dev-scripts section from ticket 01 is kept
- [ ] Supported browsers stated: Chrome is the reference runtime; other Chromium-based browsers are untested
- [ ] Every claim is checked against the code: features, limits, timeouts, error codes and scenario names match what is implemented
