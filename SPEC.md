# Spec: Claude Research browser extension

Vocabulary follows [GLOSSARY.md](GLOSSARY.md). The reasons behind the decisions are in [docs/adr/](docs/adr/). This spec says *what* to build and refers to the ADRs for *why*.

## Problem Statement

Researching a question on the web means searching, opening a dozen tabs, reading each page, keeping track of which page said what, and then writing it all up with sources. It is slow, it clutters the browser, and the trail of where each fact came from is easily lost.

There is a second, audience-specific problem. This prototype exists to show, end to end, how an agent-style research feature should be designed in a browser: the overall picture first (the agent loop), then the contract between the decision-maker and the code that carries out its decisions, the **Run** lifecycle, and what happens when things fail. A reviewer must be able to load it in under a minute without an account or key, watch it work, and read the code and decision records to judge the design.

## Solution

A Manifest V3 browser extension with a side panel. The user types a research question and starts a **Run**. The extension does the browsing itself: it searches, reads pages without disturbing the user's tabs, and extracts their text. An **Agent** decides each next **Action** and keeps **Notes** on what it learned. The user watches each **Step** appear live with its takeaway. When the research is done (or stopped by the user or a limit), a **Report** is written and appears in the panel once it is complete, with numbered **Citations** that point to their **Sources**. The Report can be opened full-width and saved as PDF or Markdown. Every Run is saved and can be reopened from a history list. Runs survive the panel being closed, the service worker being stopped, and the network dropping out.

It works in two modes:
- **Mock mode** (default, needs no key): a scripted Agent in a deterministic fake web. Four selectable scenarios show the happy path and the main failure paths.
- **Own-key mode:** the user pastes their own Anthropic API key, and the extension uses a real model, real search and real pages.

## User Stories

### Starting and following a Run

1. As a researcher, I want to type a question into the side panel and start a Run, so that the extension researches it for me.
2. As a keyboard user, I want to start a Run with Cmd/Ctrl+Enter from the question field, so that I don't have to reach for the mouse.
3. As a researcher, I want my half-typed question kept if the panel closes before I start, so that I don't lose what I wrote.
4. As a researcher, I want the Start button disabled while a Run is active, with the reason shown, so that I don't accidentally start parallel Runs.
5. As a researcher, I want each Step to appear in a live list as it happens ("Searching: …", "Reading: <title>"), so that I can see what the Agent is doing.
6. As a researcher, I want each finished Step to show the Agent's Note for it, so that I can follow what was learned, not just what was clicked.
7. As a researcher, I want failed Steps shown with an icon and a plain-language reason ("✕ Blocked: the site refused access"), so that I understand what happened without relying on colour.
8. As a researcher, I want the Run to carry on when a single page fails, so that one bad site doesn't ruin the research.
9. As a researcher, I want a message when a Step takes longer than about 20 seconds ("Taking longer than usual. You can wait or write the report now"), so that a slow step never looks like a frozen one. The same goes for writing the Report, measured against what is usual for the model writing it ("Still writing the report. This can take a couple of minutes. You can wait or cancel.").
10. As a researcher, I want to see progress against the limits (e.g. "Page 3 of 8"), so that I know roughly how long is left.
11. As a researcher, I want to close the side panel and reopen it without losing anything, so that I can do other things while the Run works.
12. As a researcher, I want my own tabs left alone while the Run reads pages, so that the research doesn't disrupt my work.
13. As a researcher, when the extension must render a page in a real tab, I want those tabs grouped in one collapsed "Research" tab group that disappears when the Run ends, so that I can see the agent is working without it cluttering my tabs.

### Stopping, finishing, recovering

14. As a researcher, I want a "Write report now" button, so that I can get a Report from the research gathered so far when I've seen enough.
15. As a researcher, I want to cancel a Run, with a confirmation because it discards the research, so that I can stop a Run I no longer need without doing it by accident.
16. As a researcher, I want a Run that reaches its step, page or time limit to still produce a Report that says it stopped at a limit, so that limits never leave me with nothing.
17. As a researcher, I want a Run to continue on its own after the browser stops the extension's background process, so that I never have to restart research because of browser internals.
18. As a researcher, I want a Run interrupted by a browser restart to wait for me with a Resume button instead of restarting silently, so that nothing runs without me knowing.
19. As a researcher, I want a Run to pause when I go offline and continue on its own when I'm back, so that a dropped connection costs me nothing.
20. As a researcher, I want a Run that keeps failing (3 failed Steps in a row) to stop and tell me why, so that it doesn't waste money on a dead end.
21. As a researcher, I want fatal errors explained in plain language with what I can do next ("Rate limited by the provider. Resume available."), so that I'm never left with just "Error".
22. As a researcher, I want Resume offered only when retrying can actually help, so that I don't waste attempts on errors like an invalid key.
23. As a researcher, I want a resumed Run to continue from the phase it stopped in, so that a failure during writing doesn't repeat the research.
24. As a researcher, I want to be notified by the browser when a Run finishes while the panel is closed, so that I know when to come back.

### The Report

25. As a researcher, I want the Report to appear complete, in one go, when it is ready, with the Steps still readable while it is written, so that the text never jumps around under me and I never read a half-written Report (ADR 0013).
26. As a researcher, I want numbered Citations in the Report that link to a Sources list, so that I can check where each claim came from.
27. As a researcher, I want a Citation to show the source's title and domain on hover or focus, so that I can judge it without leaving the text.
28. As a researcher, I want each Source in the list to link to the original page (opening in a new tab) and back to where it was cited, so that I can move between claim and source easily.
29. As a researcher, I want the Report written in the language of my question, so that a Polish question gets a Polish Report.
30. As a researcher, I want to open the Report full-width in a tab, so that I can read it comfortably.
31. As a researcher, I want to save the Report as a PDF, so that I can share or archive it.
32. As a researcher, I want to download the Report as Markdown, so that I can paste it into my notes.
33. As a researcher, if a Report can't be rendered, I want to see its plain text with a Copy button, so that I still get my result.

### History

34. As a researcher, I want a list of past Runs with question, status and date, so that I can find earlier research.
35. As a researcher, I want to reopen any past Run and see its Steps and Report, so that I can revisit results.
36. As a researcher, I want a damaged or outdated saved Run shown as "This run can't be displayed" without breaking the rest of the history, so that one bad record doesn't hide all the others.

### Settings and modes

37. As a reviewer, I want the extension to work in Mock mode with no account or key, so that I can try it in under a minute.
38. As a reviewer, I want to choose a Mock scenario (happy path, prompt injection, invalid reply, rate limited), so that I can see how each failure path is handled.
39. As a researcher, I want to paste my own API key, so that I can run real research on my own account.
40. As a researcher, I want my key kept only until the browser closes unless I tick "Remember key on this device", so that the key isn't left on disk by default.
41. As a researcher, I want to pick the model (Opus 5.5 by default, Sonnet 5.5 or Haiku 5.5 to save money), so that I control the cost on my own key.
42. As a researcher, I want to set the step, page and time limits, so that I control how deep and how expensive a Run gets.
43. As a researcher, I want an invalid key reported next to the key field with what to do, so that I can fix it quickly.

### Privacy and safety

44. As a researcher, I want pages read without my cookies by default, so that my logged-in accounts aren't exposed to the model.
45. As a researcher, I want a list of Excluded domains (with sensible defaults like mail and banking) that never get a logged-in tab, so that my private accounts stay out of research.
46. As a researcher, I want the Agent prevented from opening any URL that this Run's searches didn't return, so that a hostile page can't trick it into sending my data elsewhere.
47. As a researcher, I want blocked attempts shown as Steps ("✕ Not allowed: URL wasn't in the search results"), so that I can see the protection working.
48. As a researcher, I want no script running inside the pages I browse, so that the extension has a minimal footprint on my browsing.

### Accessibility

49. As a screen-reader user, I want short phase updates announced ("Searching", "Reading page 3 of 8", "Writing report"), so that I know progress without being flooded by every Note.
50. As a screen-reader user, I want the Report announced once when it's ready ("Report ready, 6 sources") rather than while it is being written, so that I can read it when I choose.
51. As a screen-reader user, I want fatal errors announced immediately, so that I know action is needed.
52. As a screen-reader user, I want focus never moved for me, with a "Go to report" control instead (shown when keyboard focus reaches it, like a skip link), so that I'm not pulled away from what I'm doing.
53. As a screen-reader user, I want Citations announced with their source's title, so that "[3]" is meaningful.
54. As a screen-reader user, I want the Report's headings in a correct hierarchy and its language declared, so that I can navigate by heading and hear correct pronunciation.
55. As a keyboard user, I want every control reachable and operable by keyboard, with a visible focus ring, so that I can use everything without a mouse.
56. As a keyboard user, I want a shortcut that opens the side panel, so that I can get to it quickly.
57. As a user with low vision, I want the panel to work at 200% zoom with no horizontal scrolling and AA contrast in light and dark mode, so that I can read it comfortably.
58. As a user sensitive to motion, I want spinners and typing animations turned off when I've asked for reduced motion, so that the UI is calm.

### Reviewer and maintainer

59. As a reviewer, I want the README to start with the overall picture (the agent loop) before any technical detail, so that I see the design reasoning first.
60. As a reviewer, I want the Action contract defined in one place that gives types, runtime validation and the tool definitions, so that I can read the contract once and trust it.
61. As a reviewer, I want the Run lifecycle as one pure function with a readable transition table, so that I can check the state machine at a glance.
62. As a reviewer, I want each significant decision recorded as an ADR with its rejected alternatives, so that I can see the trade-offs considered.
63. As a maintainer, I want the model provider isolated behind the Agent interface, so that moving the loop to a server later means adding one implementation, not rewriting the UI.

## Implementation Decisions

### Platform and stack
- Manifest V3, Chrome as the reference runtime, `minimum_chrome_version` 116 (needed for the side panel `open()` API). Other Chromium-based browsers are untested and stated as such.
- TypeScript, Vite (plain multi-entry config: side panel, full-report page, offscreen document, service worker; no extension build plugin), React for the UI.
- Approved dependencies: `react`, `react-dom`, `vite`, `typescript`, `@vitejs/plugin-react`, `@mozilla/readability`, `zod`, `@anthropic-ai/sdk`. Dev only: `vitest`, `@testing-library/react`, `@testing-library/dom` (its required peer), `jsdom`, `axe-core`, and the type packages `@types/react`, `@types/react-dom` and `@types/chrome`. Anything else must be approved first.
- Deliberately not used: no state-machine library, no Markdown library, no PDF library, no content script.
- Permissions: `sidePanel`, `storage`, `unlimitedStorage`, `offscreen`, `alarms`, `scripting`, `tabs`, `tabGroups`, `notifications`, and host permissions for fetching arbitrary pages.

### Modules
- **Run engine** (service worker): runs the loop, owns the lifecycle, and is the only writer of Runs. Depends only on these interfaces: Agent, Web, Store, Clock, Network. Mock mode and tests supply fakes for all five.
- **Agent interface:** decide the next Action from a Run, and write the Report for a Run as a text stream. Implementations: **MockAgent** (scripted per scenario, realistic delays) and **BYOKAgent** (Anthropic SDK). A **RemoteAgent** over a WebSocket is a stretch goal only (ADR 0001).
- **Web interface:** `search(query)` returns ranked results (title, URL, snippet); `readPage(url)` returns extracted text and title, or a typed failure. Implementations: real (DuckDuckGo HTML results, rendered in a tab; fetch plus offscreen extraction with tab fallback) and mock (fixture results and bundled fixture pages).
- **Store:** `chrome.storage.local`, one key per Run plus an index for the history list. Validates on read.
- **Contract module:** the zod schemas for the Actions, which give the TypeScript types, runtime validation and the tools' JSON Schemas (ADR 0009).
- **UI:** side panel (a research view with the question, live Step list and Report, and separate History and Settings views) and the full-report page. The UI only reads the Store and sends one-way commands (ADR 0007).

### Action contract (ADRs 0004, 0005, 0009)
- Three Actions, each a tool with a strict schema and a required `notes` argument (what was learned from the previous result):
  - `search` with `query`
  - `open_page` with `url`
  - `finish` with `language` (BCP-47 tag of the Report's language) and optionally the URLs of the Sources it considers most important.
- `finish` only ends the research; the Report is written by a separate streamed call. The stream stays inside the engine, which saves the Report once, when it is complete (ADR 0013).
- Requests use `tool_choice: auto`, `disable_parallel_tool_use: true`, `strict: true` on every tool, and a system prompt requiring exactly one tool call. A reply with no tool call, or one that fails validation, is retried once; a second failure fails the Run with `invalid_agent_reply`.
- Each decision is a fresh, single-message request (ADR 0010) containing the question, earlier Steps as Action plus Note, and the full text of only the latest page, capped as a safety limit. Page text is wrapped in delimiters and marked untrusted. The stable prefix (system prompt and tools) is cached.
- Report writing receives all Notes plus capped excerpts of the Sources and streams plain text with `[n]` Citation markers.

### Model integration (BYOKAgent)
- `@anthropic-ai/sdk` with `dangerouslyAllowBrowser: true` (the user's own key), `maxRetries: 0`, and explicit timeouts.
- Default model `claude-opus-5-5` with `effort: "medium"` set explicitly; selectable alternatives `claude-sonnet-5-5` and `claude-haiku-5-5`.
- Server-side refusal fallback enabled (`fallbacks: "default"` with the `server-side-fallback-2026-07-01` beta) for Opus 5.5 and Sonnet 5.5; Haiku 5.5 has no server-side fallback, so its refusals end the Run directly. `stop_reason` is checked before reading content; a final refusal fails the Run with `refused` (not retryable).
- SDK error classes map to Run errors: rate limit (and overloaded) and connection errors are retryable; authentication errors are fatal and shown next to the key field; any other rejected request (such as a model the key can't use) fails the Run with `request_rejected`.

### Reading pages (ADRs 0002, 0003)
- Default: fetch with `credentials: "omit"`, then parse and extract with Readability in the offscreen document.
- Fallback: if the extracted text is shorter than about 500 characters, render the page in an inactive tab inside one collapsed "Research" tab group and extract from the live DOM via a single injected script. Never for Excluded domains. The group is removed when the Run ends. This is the first item to cut.
- **Discovered URL check:** an `open_page` URL must match one of this Run's search results, compared after dropping the fragment and lowercasing the host, with the query string matching exactly. Otherwise the Step fails with `url_not_allowed`. Links found inside pages are not followed.
- Excluded domains: a user-editable list with defaults (mail, banking, the user's Google account).

### Run lifecycle (ADRs 0006, 0008, 0012, 0013)
- States: `running`, `writing`, `done`, `cancelled`, `failed`, `interrupted`, `paused`. Only one active Run at a time.
- The lifecycle is one pure transition function over discriminated unions with an exhaustive switch.

| From | Event | To |
|---|---|---|
| (start) | Start | `running` |
| `running` | Agent calls `finish` / limit reached / "Write report now" | `writing` |
| `running`, `writing` | Cancel (confirmed) | `cancelled` |
| `running`, `writing` | fatal error | `failed` |
| `running`, `writing` | browser restarted | `interrupted` |
| `running`, `writing` | browser offline | `paused` |
| `writing` | Report complete | `done` |
| `paused` | back online (checked on alarm) | phase it was in |
| `paused` | Cancel | `cancelled` |
| `interrupted` | Resume | phase it was in |
| `failed` | Resume (retryable errors only) | phase it was in |

- The Run records which phase it was in when it stopped.
- Every Run records the Agent that works on it, set at Start: `{ mode: 'mock', scenario }` or `{ mode: 'byok', model }`. A `writing` Run records `writingStartedAt`, set on `finish` and again when a Run resumes into writing. A Run has a `report` only once it is `done`; a Run that leaves `writing` any other way keeps no partial Report.
- Each Step is saved as `pending` before its Action runs, then updated with its result or failure. On service-worker start, `pending` Steps are run again (every Action only reads, so this is safe); an interrupted report-writing step starts over.
- While a Run is active, a recurring alarm (~30s) wakes the service worker to continue it. On browser start, active Runs become `interrupted`.

### Failures, timeouts and retries (ADR 0012)
- Timeouts: decision ~60s, search ~10s, page fetch ~10s, tab fallback ~15s, report stream fails after ~30s with no activity (text, or the model's thinking progress, which is never shown), plus a whole-Run time limit.
- Step failures (recorded on the Step, passed to the Agent, Run continues): `page_blocked`, `page_timeout`, `extraction_empty`, `url_not_allowed`, `search_unavailable`.
- Run failures (move the Run to `failed` with `{ code, retryable }`):
  - retryable: `rate_limited` (after 3 retries with back-off respecting `retry-after`), `agent_timeout`, `repeated_step_failures` (3 failed Steps in a row), `connection_error`
  - not retryable: `invalid_agent_reply`, `auth_failed`, `refused`, `request_rejected`
- Search has no fallback provider; this is deliberate. When search is unavailable, the Agent is told and either finishes with what it has or the Run fails as retryable.
- Every user-facing error message says what happened and what the user can do.

### Storage and messaging (ADR 0007)
- Each Run has a `schemaVersion`. A Run that fails validation on read is listed as "This run can't be displayed" and never breaks the history list.
- The Report is saved once, when it is complete; nothing is saved while it is written (ADR 0013). Runs are at `schemaVersion` 2; Runs from earlier builds are listed as damaged, with no migration.
- Commands from the UI: `start`, `cancel`, `writeNow`, `resume`, sent one way. The UI updates from `chrome.storage.onChanged`.
- The question draft is saved to `chrome.storage.session` as the user types.
- The API key is stored in `chrome.storage.session` by default and in `chrome.storage.local` only if "Remember key on this device" is ticked. Never `chrome.storage.sync`.

### UI
- Side panel views: the research view (question form, live Step list, Report), the History view and the Settings view. The panel shows one at a time. A History button in the panel header opens the History view, which moves focus to its heading; its Back button returns focus to the History button, and opening a past Run returns to the research view with focus on that Run's question. While the Report is written, the Step list stays open and the Report section holds one line, "Writing report from n sources…"; if writing goes on longer than the threshold for the Run's Agent (`SLOW_WRITING_MS`: per model in own-key mode, short in Mock mode so it can be shown), a message says it is still writing and offers Cancel. Once the Run is done, its Step list folds under a summary ("Research steps", with the Step and page counts) and the complete Report appears in the same change, so the Report leads; the user can unfold the Steps. "Go to report" is offered only once the Report is there. A gear button named "Settings" in the panel header opens the Settings view, which moves focus to its heading; its Back button returns to the research view and moves focus back to the gear button. A Run keeps going while Settings is open, and the status region keeps announcing it. Settings stay in the side panel rather than a browser options page, so a reviewer can switch Mock scenario between Runs and an invalid key is reported next to the key field; the research view then says to open Settings to fix it. Above the question, one line says what the next Run will use: the mode, and the Mock scenario (Mock mode) or the model (own-key mode).
- Each section, and the Settings view, has its own error boundary. If Report rendering fails, the plain text is shown with a Copy button.
- Report rendering converts model output into React elements (paragraphs, headings, lists, Citations); it never injects HTML. Headings are rebased so the Report starts one level below the heading it sits under (`h3` in the side panel, under its `h2` "Report") with no skipped levels. The container's `lang` comes from `finish`.
- Citations are in-page links to the Sources list, named "Source n: <title>", with a hover/focus preview (title and domain) that can be dismissed with Esc and hovered over (WCAG 1.4.13). Each Source links to the page (marked "opens in new tab") and back to its Citation.
- The full-report page reads the Run by id. PDF is produced by the browser's print dialog with a print stylesheet; Markdown is a download.
- A browser notification is shown when a Run finishes while the panel is closed.

### Accessibility (ADRs 0011, 0013)
- Target: WCAG 2.2 AA.
- Step list: `role="log"` that doesn't announce. One visually hidden polite status region announces short phase changes, at most once every ~3s. The Report section is `aria-busy` while the Report is written and announced once when ready. Fatal errors use `role="alert"`. Focus is never moved automatically.
- Native elements only. Cancel confirmation in a native `<dialog>`. A `commands` shortcut opens the panel; Cmd/Ctrl+Enter starts a Run.
- Status shown with icon and text; AA contrast in light and dark mode; visible `:focus-visible` ring; `prefers-reduced-motion` respected; reflow at 200% zoom in a ~360px panel; targets at least 24×24px; form errors linked with `aria-invalid` and `aria-describedby`.

### Mock mode
- A complete fake world: MockAgent, mock search, and fixture pages bundled with the extension. Deterministic and works offline.
- Scenarios:
  - **Happy path:** 2 searches, 4 pages (one returns 403), then a Report with Citations, shown when complete.
  - **Prompt injection:** a fixture page hides an instruction to open an attacker URL with data in the query string. The attempt fails with `url_not_allowed` and the Run continues.
  - **Invalid reply:** the Agent replies with text instead of a tool call, is retried once, and recovers.
  - **Rate limited:** three 429s lead to `failed` (retryable) with Resume.

## Testing Decisions

- **What a good test is:** it drives the system through a seam and checks behaviour a user or reviewer would recognise, such as the saved Run, what's on screen, what's announced, and what commands are sent. It never checks private functions or internal call order. Tests use the glossary's vocabulary.
- **Seam 1, the Run engine (main seam):** construct the engine with a scripted Agent, a fake Web, an in-memory Store, a controllable Clock and a toggleable Network; start a Run; check the saved Run (Steps, Notes, status, error codes, Report). Covers the loop, lifecycle, Discovered URL check, Excluded domains, retries with back-off, timeouts, the circuit breaker, `paused`, limits leading to writing, "Write report now", cancel, and recovery (a second engine started on the same Store simulates a service-worker restart, including re-running `pending` Steps). The four Mock scenarios are test cases here. Additional failure-path cases: offline then back online, a decision timeout, a report stream that stalls, a corrupt stored Run, and a refusal.
- **Transition table test:** a small table-driven test of the lifecycle function, one row per transition in the table above, including rejected transitions. It's kept as readable documentation of the state machine.
- **Seam 2, the UI from the Store:** render the side panel and the full-report page for a given saved Run with Testing Library; query only by role and accessible name; check rendered content, status-region announcements, alerts, commands sent, and error-boundary fallbacks; run axe on the Step list, the Report and the Settings view.
- **Seam 3, the BYOK adapter:** feed recorded model responses and SDK errors to BYOKAgent and check the result: a valid tool call becomes an Action, text without a tool call is an invalid reply, a refusal maps to `refused`, a rate limit maps to retryable, and an authentication error maps to `auth_failed`. Apart from the opt-in live checks, this is the only test that knows about the provider.
- **Opt-in live checks:** a `*.live.test.ts` file calls the real API with the developer's own key and is skipped unless its environment variable is set, so `npm test` never spends money. It measures what recorded responses cannot, such as how long each model thinks before writing the Report (ticket 25), and it knows about the provider like Seam 3.
- **Manual checks at each phase checkpoint:** a keyboard-only pass and a VoiceOver pass over one full Run. In Phase 2, also stop the service worker during a real Run and check it continues. In Phase 3, check the saved PDF with a PDF accessibility checker.
- **Prior art:** none, since the repository is new. These tests set the pattern.

## Out of Scope

- "Use the current page as context" (it needs its own privacy design and is listed under next steps).
- Running the loop on a server, cross-device sync, and accounts. RemoteAgent is a stretch goal only.
- Following links found inside pages, and asking the user to approve individual Actions (not needed while every Action only reads).
- Parallel Runs.
- Model providers other than Anthropic, and a paid search API.
- Actions with side effects (clicking, filling in forms).
- Firefox, Safari, and verified support for other Chromium-based browsers.
- Translating the UI (the Report follows the question's language; the UI is in English).

## Further Notes

- **Build phases, with a checkpoint at the end of each:**
  1. Core in mock mode: contract, lifecycle and its tests, Store, engine, MockAgent and fake world, side panel with streaming Report. Checkpoint: the loop and lifecycle can be explained without notes; keyboard and VoiceOver pass.
  2. Real integrations: BYOKAgent, settings, DuckDuckGo search, fetch and extraction, Discovered URL check, Excluded domains, recovery, timeouts, circuit breaker, `paused`. Checkpoint: a real Run works and survives the service worker being stopped.
  3. Polish and delivery: full-report page with PDF and Markdown, history, notification, README, video. Checkpoint: ready to send.
- **Cut order if time runs short:** the tab fallback, then the notification, then RemoteAgent.
- **README outline:** the overall picture (how a person researches, and the agent loop as the same process), "Why in the browser?" (what it offers today: no server, so Runs, the key and the loop stay on the user's machine; pages fetched from the user's own browser and connection, which sites block less than cloud scrapers; real rendering through the tab fallback; working beside the user's tabs. Then what is deliberately left out and why: the current page as context, the user's logged-in access, and Actions with side effects, which are the strongest reasons to be in a browser but need the privacy and safety design to come first), a three-row table separating where Runs are stored, who holds the model key, and where the loop runs, Mermaid architecture and state diagrams, the Action contract, error handling, accessibility, trade-offs (client-side state, bring your own key, mock adapter, search as the weakest link), links to the ADRs, "How I built this" (built openly with Claude Code, including where the AI was overruled), and what would change for production (server-side loop, licensed search API, current page as context with its own privacy design).
- **Positioning:** the repository is presented as a standalone design study.
- **Video (~1:45):** a real own-key Run (Mock mode as backup), the prompt-injection scenario, stopping the service worker and watching the Run continue, Save as PDF, then a short code tour of the Action schemas, the lifecycle function and the ADR list.
