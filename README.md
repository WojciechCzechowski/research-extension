# Claude Research browser extension

A Manifest V3 extension that researches a question on the web and writes a report with cited sources. It runs in Chrome's side panel, with no account and no server: try it in Mock mode in under a minute, or with your own Anthropic API key.

**Demo video:** [a short, unedited demo on YouTube](https://youtu.be/eUIpsjnVt1Q)

I built it to understand, end to end, how an agent-style research feature works in a browser: the agent loop, what the agent's responses look like, the lifecycle of a research run, and what happens when things fail. The words in **bold** are defined in [GLOSSARY.md](GLOSSARY.md); what it does is in [SPEC.md](SPEC.md), and why it is built this way is in [docs/adr/](docs/adr/).

- [The overall picture](#the-overall-picture)
- [Quick start](#quick-start)
- [Why in the browser?](#why-in-the-browser)
- [How it is split](#how-it-is-split)
- [The Action contract](#the-action-contract)
- [The Run lifecycle](#the-run-lifecycle)
- [When things fail](#when-things-fail)
- [Accessibility](#accessibility)
- [Trade-offs](#trade-offs)
- [Shortcuts taken](#shortcuts-taken)
- [Decision records](#decision-records)
- [How I built this](#how-i-built-this)
- [What would change for production](#what-would-change-for-production)
- [Development](#development)

## The overall picture

Think about how a person researches a question. They search, skim the results, open the most promising page, read it and jot down what matters. Then they decide what to do next: open another result, search again with better words, or stop because they know enough. When they stop, they write up the answer from their notes and say where each fact came from.

An agent does the same thing in a loop:

```mermaid
flowchart LR
    Q([Question]) --> D
    D{"Agent decides<br/>the next Action"} -->|search / open_page| C[Carry out the Action]
    C --> S["Record the Step<br/>(result or failure)"]
    S -->|"the Agent writes a Note<br/>on what it learned"| D
    D -->|finish| W[Write the Report<br/>from the Notes]
    W --> R([Report with Citations])
```

- A **Run** is one attempt to answer one question.
- The **Agent** looks at the Run and decides the next **Action**: `search`, `open_page` or `finish`. It only decides; it never carries anything out.
- The extension carries out the Action and records it as a **Step**, with its result or its failure.
- With each new Action, the Agent writes a **Note**: what it kept from the previous result, in its own words. Notes are its only memory of earlier pages, just as a person's notes are.
- When the Agent calls `finish`, the **Report** is written from the Notes, with numbered **Citations** pointing to the **Sources** it read.

The user watches each Step and its Note appear in the side panel. They can stop the research at any time with **Write report now**, or **Cancel** it. The Report appears once it is complete, and can be opened full width, saved as PDF or downloaded as Markdown. Every Run is kept in History.

Everything else in this repository is about making that loop dependable: a strict contract for Actions, a lifecycle that survives the browser stopping the extension, and failures that are shown to the user and not hidden.

## Quick start

Needs Node 20+ and Chrome 116 or later.

1. `npm install`, then `npm run build`.
2. Open `chrome://extensions`, turn on **Developer mode**, choose **Load unpacked** and select the `dist/` folder.
3. Click the extension's toolbar button (or press Alt+Shift+R) to open the side panel.
4. Type a question and press **Start** (or Cmd/Ctrl+Enter).

It starts in **Mock mode**: a scripted Agent in a fake web, with no key and no network needed. The line above the Start button says what the next Run will use. In **Settings** (the gear button), choose one of four scenarios:

| Scenario | What it shows |
| --- | --- |
| Happy path | 2 searches and 4 pages, one of which refuses access, then a Report with Citations. |
| Prompt injection | A page hides an instruction to open an attacker's URL carrying data in its query string. The Step fails with `url_not_allowed` and the Run carries on. |
| Invalid reply | The Agent replies with text instead of an Action. It is asked again once and recovers. |
| Rate limited | The model's service keeps answering with rate-limit errors. After 3 retries the Run fails as retryable and offers **Resume**. |

**Own-key mode:** in Settings, choose **Own key**, paste an Anthropic API key and save it. The key is kept in session storage and forgotten when the browser closes, unless you tick **Remember key on this device**. You can choose the model (Opus 5.5 by default, Sonnet 5.5 or Haiku 5.5) and the limits for a Run (20 Steps, 8 pages and 10 minutes by default). Searches open DuckDuckGo's results page in a background tab, and pages are fetched from your browser.

**Supported browsers:** Chrome is the reference runtime. Opera Neon has the side panel API switched off, so the same panel opens in a tab instead; loading it there shows the warning "Permission 'sidePanel' is unknown", which is harmless. Other Chromium-based browsers are untested.

## Why in the browser?

A research agent does not have to live in a browser. Being an extension gives it some things today, and leaves out others on purpose.

**What it offers today:**

- **No server.** Runs, the model key and the loop stay on the user's machine. There is nothing to host, no account, and nothing leaves the browser except the model calls and the page requests.
- **Pages fetched from the user's own browser and connection.** Sites block these requests less than they block cloud scrapers.
- **Searching the way a person does.** Each search opens DuckDuckGo's results page in a background tab and reads it, because DuckDuckGo turns away the same request made without a browser ([ADR 0014](docs/adr/0014-search-in-a-tab.md)).
- **Real rendering when it is needed.** When a fetched page has almost no text (a client-rendered app), it is rendered in a background tab. Search tabs and these tabs sit in a collapsed "Research" tab group that is removed when the Run ends.
- **Working beside the user's tabs.** The side panel stays open while they browse; the agent's own browsing never takes over their tabs.

**What is deliberately left out:**

- **The current page as context** ("research this page"). Useful, but it sends what the user is looking at to a model, so it needs its own privacy design first.
- **The user's logged-in access.** Pages are fetched without cookies, and **Excluded domains** (mail, banking, account pages) never get a rendered tab. The search tab is the one exception: it is an ordinary tab on DuckDuckGo, so it carries the user's DuckDuckGo cookies (settings such as region; DuckDuckGo has no account), and searches appear in the browser's history. Logged-in research is the strongest reason to be in a browser, and also the riskiest.
- **Actions with side effects** (clicking, filling in forms). Every Action today only reads, which is what keeps the safety model ([ADR 0003](docs/adr/0003-contain-data-flow-not-approve-actions.md)) and crash recovery ([ADR 0006](docs/adr/0006-write-ahead-steps-and-rerun-on-recovery.md)) simple.

## How it is split

Three questions are easy to blur, so they are kept apart ([ADR 0001](docs/adr/0001-client-driven-agent-loop.md)):

| Question | In this prototype | In a production product |
| --- | --- | --- |
| Where are Runs stored? | `chrome.storage.local`, on the user's machine | A server, so they sync across devices |
| Who holds the model key? | The user (bring your own key), or no key in Mock mode | The vendor, on the server |
| Where does the loop run? | The extension's service worker | A server, with the extension carrying out Actions |

```mermaid
flowchart TB
    subgraph Views["Views (read only)"]
        Panel["Side panel"]
        ReportPage["Full-report page"]
    end
    Store[("Store<br/>chrome.storage.local")]
    Engine["Run engine<br/>(service worker)"]
    Agent["Agent<br/>MockAgent or BYOKAgent"]
    Web["Web<br/>mock, or real search and pages"]
    Model(["Anthropic API"])
    Sites(["DuckDuckGo and web pages"])
    Offscreen["Offscreen document<br/>(parses HTML with Readability)"]

    Panel -- "one-way commands" --> Engine
    Engine -- "saves every change" --> Store
    Store -- "storage.onChanged" --> Views
    Engine -- "decide / write Report" --> Agent
    Engine -- "search / readPage" --> Web
    Agent -.-> Model
    Web -.-> Sites
    Web --> Offscreen
```

- **The Run engine** in the service worker runs the loop, owns the lifecycle and is the only writer of Runs. It depends on five interfaces: Agent, Web, Store, Clock and Network. Mock mode and the tests supply fakes for all five ([`src/background/interfaces.ts`](src/background/interfaces.ts)).
- **The Agent** has two jobs: decide the next Action from a Run, and write the Report as a stream of text. `MockAgent` plays the scenarios; `BYOKAgent` calls the model through the official SDK ([ADR 0009](docs/adr/0009-zod-contract-and-official-sdk.md)). The Agent interface is the seam for moving the loop to a server later.
- **The Store is the single source of truth** ([ADR 0007](docs/adr/0007-storage-as-single-source-of-truth.md)). The side panel and the full-report page are views of it: they read the Run and update from `chrome.storage.onChanged`, and send commands one way. Closing and reopening the panel loses nothing, because there is no connection to lose.
- **The Web reads search results in a tab and pages by fetching.** A search opens DuckDuckGo's results page in an inactive tab and reads its rendered HTML ([ADR 0014](docs/adr/0014-search-in-a-tab.md)). Pages are fetched first and rendered in a tab only as a fallback ([ADR 0002](docs/adr/0002-fetch-first-tab-fallback.md)). Parsing happens in an offscreen document; the tabs get one injected function each, and there is no content script.

## The Action contract

The Agent answers each "what next?" with exactly one tool call. There are three, defined once as zod schemas in [`src/shared/contract.ts`](src/shared/contract.ts), which give the TypeScript types, the runtime validation and the tools' JSON Schemas, so the three can't drift apart ([ADR 0009](docs/adr/0009-zod-contract-and-official-sdk.md)):

| Action | Arguments | What it does |
| --- | --- | --- |
| `search` | `query`, `notes` | Searches the web and returns ranked results (title, URL, snippet). |
| `open_page` | `url`, `notes` | Reads one page. The URL must be one this Run's searches returned (a **Discovered URL**). |
| `finish` | `language`, `notes`, optional `sourceUrls` | Ends the research. `language` is the Report's BCP-47 tag, used as its `lang`. |

A typical exchange, as the engine sees it:

```jsonc
// The Agent decides, after reading a page:
{ "name": "open_page",
  "url": "https://en.wikipedia.org/wiki/Tidal_power",
  "notes": "The first result says La Rance (France, 1966) produces about 500 GWh a year." }

// The engine records the Step:
{ "status": "done",
  "action": { "name": "open_page", "url": "https://en.wikipedia.org/wiki/Tidal_power", "notes": "…" },
  "result": { "type": "page", "title": "Tidal power - Wikipedia", "text": "…" } }
```

- **`notes` is required on every Action.** Each decision gets the question, the earlier Steps reduced to their Action and Note, and the full text of only the latest page. Context grows by a paragraph per Step instead of a whole page ([ADR 0005](docs/adr/0005-notes-instead-of-full-history.md)), and each decision is a fresh, single-message request ([ADR 0010](docs/adr/0010-fresh-request-per-decision.md)).
- **`finish` only ends the research.** The Report is written by a separate streamed call, with `[n]` Citation markers ([ADR 0004](docs/adr/0004-tool-calls-and-separate-report-writing.md)). The stream stays inside the engine, which saves the Report once, when it is complete; the panel shows it only then ([ADR 0013](docs/adr/0013-report-shown-only-when-complete.md)).
- **Replies are validated.** A reply with no tool call, or one that fails validation, is asked for again once. A second invalid reply fails the Run with `invalid_agent_reply`.
- **Pages are untrusted.** Their text is wrapped in delimiters and marked untrusted in the prompt, but that is not relied on. What keeps a hostile page from leaking data is the Discovered URL check in code: `open_page` may only open a URL from this Run's search results, compared exactly on the query string, where leaked data would travel. Links inside pages are never followed ([ADR 0003](docs/adr/0003-contain-data-flow-not-approve-actions.md)).

## The Run lifecycle

The lifecycle is one pure function, `transition(run, event)`, in [`src/background/lifecycle.ts`](src/background/lifecycle.ts), with no state-machine library ([ADR 0008](docs/adr/0008-run-lifecycle.md)). A Run is working while it is `running` (researching) or `writing` its Report. Every way out of those two applies to both, so the diagram groups them:

```mermaid
stateDiagram-v2
    direction LR
    state "Working" as working {
        [*] --> running: start
        running --> writing: finish
    }
    working --> done: Report complete
    working --> cancelled: cancel
    working --> failed: fatal error
    working --> interrupted: browser restarted
    working --> paused: offline
    paused --> working: back online
    paused --> cancelled: cancel
    interrupted --> working: resume
    failed --> working: resume (retryable only)
    done --> [*]
    cancelled --> [*]
```

`finish` comes from the Agent, a limit, or **Write report now**. Only `writing` reaches `done`. Every arrow back into Working returns the Run to the phase it stopped in.

<details>
<summary>Every transition, as the function implements it</summary>

| From | Event | To |
| --- | --- | --- |
| (start) | Start | `running` |
| `running` | Agent calls `finish`, a limit is reached, or Write report now | `writing` |
| `writing` | Report complete | `done` |
| `running`, `writing` | Cancel | `cancelled` |
| `running`, `writing` | Fatal error | `failed` |
| `running`, `writing` | Browser restarted | `interrupted` |
| `running`, `writing` | Browser offline | `paused` |
| `paused` | Back online (checked on the alarm) | The phase it was in |
| `paused` | Cancel | `cancelled` |
| `interrupted` | Resume | The phase it was in |
| `failed` | Resume (retryable errors only) | The phase it was in |

</details>

- **Only one Run is active at a time** (`running`, `writing` or `paused`), and there is no queue.
- **Limits end the research, they don't fail it.** At the step, page or time limit, the Run moves to writing and the Report says it stopped at a limit.
- **A stopped Run remembers the phase it was in.** Resuming returns it there, so research is never repeated just to rewrite a Report.
- **Steps are saved before they run** ([ADR 0006](docs/adr/0006-write-ahead-steps-and-rerun-on-recovery.md)). A Step is saved as `pending` before its Action is carried out. If the browser stops the service worker, a recurring alarm (every 30 s while a Run is active) wakes it, and the `pending` Step simply runs again. That is safe because every Action only reads. After a browser restart, the Run is not continued without the user: it waits as `interrupted` with **Resume**.

## When things fail

Failures are split by what they affect ([ADR 0012](docs/adr/0012-timeouts-single-retry-owner-circuit-breaker.md)):

- **A Step failure** is recorded on the Step, shown to the Agent, and the Run carries on: `page_blocked`, `page_timeout`, `extraction_empty`, `url_not_allowed`, `search_unavailable`.
- **A Run failure** moves the Run to `failed` with a code and whether it is retryable. Retryable ones offer **Resume**:

| Retryable | Not retryable |
| --- | --- |
| `rate_limited` (after 3 retries, waiting 2 s, 4 s, then 8 s, or longer if `retry-after` asks) | `invalid_agent_reply` |
| `agent_timeout` | `auth_failed` (also shown next to the key field) |
| `connection_error` | `refused` (the model declined to answer) |
| `repeated_step_failures` (3 failed Steps in a row) | `request_rejected` (for example a model the key can't use) |

- **Every operation has a timeout:** a decision 60 s, a search 20 s (its tab 15 s), a page fetch 10 s, a tab fallback 15 s, and the Report stream fails after 30 s with no text and no progress from the model's hidden thinking.
- **The loop alone retries.** The SDK runs with `maxRetries: 0`, so every retry is a saved, visible wait ("Retrying in 4 s (retry 2 of 3)") that survives a service-worker restart, not a hidden attempt inside the SDK.
- **A circuit breaker** stops the Run after 3 failed Steps in a row, rather than spending model calls on a dead network.
- **Offline is not a failure.** When the browser goes offline, the Run is `paused` and continues on its own once the browser is back online.
- **Every message says what happened and what the user can do**, for example "The model took too long to respond. Resume the Run to try again; it continues from where it stopped."

## Accessibility

The target is WCAG 2.2 AA. The interesting part is live updates ([ADR 0011](docs/adr/0011-quiet-live-updates.md)): a Run produces updates on its own timeline, often for minutes, and announcing every Note would bury a screen-reader user.

- The Step list is a `role="log"` that doesn't announce itself.
- One polite status region announces only short phase changes ("Searching", "Reading page 3 of 8", "Writing report", "Report ready, 6 sources"), at most once every 3 seconds.
- Fatal errors use `role="alert"`.
- Focus is never moved without the user asking. A "Go to report" control appears for keyboard users instead.
- Native elements throughout, including a native `<dialog>` to confirm Cancel. Citations are links with a preview that can be dismissed with Esc (WCAG 1.4.13), and the Report's container carries the language the Agent chose.
- The tests query only by role and accessible name, and run axe on the Step list, the Report, Settings and History.

## Trade-offs

- **Client-side state.** Everything lives in `chrome.storage.local`. It is simple to inspect and recover, and nothing needs hosting, but Runs don't sync across devices.
- **Bring your own key.** The model is called from the browser with the user's key (`dangerouslyAllowBrowser`), which is acceptable only because it is their key. A product would keep the key on its server.
- **The mock adapter.** Mock mode is a complete fake world: a scripted Agent, mock search and fixture pages bundled with the extension. It lets anyone see the design without a key, and makes the tests deterministic. The cost is a second Agent and Web to keep in step with the real ones.
- **Search is the weakest link.** It reads DuckDuckGo's HTML results page in a tab: free and keyless, but unofficial, and it can break, rate-limit or show a bot check without warning. A bot check fails the Step; nothing tries to get past it. There is deliberately no fallback provider; when search is unavailable, the Agent is told and either finishes with what it has or the Run fails as retryable.

## Shortcuts taken

This is a prototype, and speed of delivery came first. These limits are deliberate, not oversights:

- **One research at a time.** Only one Run can be active. **New research** is offered only once it has ended, and there is no queue. Running several in parallel would multiply model cost, rate-limit errors and UI complexity, so it was left out ([ADR 0008](docs/adr/0008-run-lifecycle.md)).
- **A tab instead of a side panel where there is none.** Browsers without `chrome.sidePanel` (Opera Neon) get the panel page in an ordinary tab, not in Opera's own sidebar (`sidebar_action`). It works the same, but it is not docked beside the page being read.
- **One search provider, no fallback.** DuckDuckGo's HTML results page, unofficial and unpaid, read in a background tab because DuckDuckGo bot-checks requests made without one (see [Trade-offs](#trade-offs) and [ADR 0014](docs/adr/0014-search-in-a-tab.md)). A second engine is added only if searches still hit bot checks.
- **No migration of saved Runs.** When the Run format changed, Runs saved by earlier builds were listed as damaged instead of being converted ([ADR 0013](docs/adr/0013-report-shown-only-when-complete.md)).
- **A Run cancelled after "Write report now" reads "Research cancelled".** A cancelled Run keeps no record of the phase it was in, so the Step list cannot tell that its Report was being written.
- **The saved PDF has not been checked with a PDF accessibility checker.** The print stylesheet is built for it, but the manual check was not done.
- **Only Chrome is tested.** Opera Neon was tried by hand; other Chromium-based browsers are untested.

## Decision records

Each significant decision is recorded in [docs/adr/](docs/adr/) with the options it rejected:

| ADR | Decision |
| --- | --- |
| [0001](docs/adr/0001-client-driven-agent-loop.md) | The agent loop runs in the extension, behind an Agent interface that a server-side Agent could replace. |
| [0002](docs/adr/0002-fetch-first-tab-fallback.md) | Pages are fetched first and rendered in a background tab only when they have almost no text. |
| [0003](docs/adr/0003-contain-data-flow-not-approve-actions.md) | A read-only agent is protected by limiting where data can go, not by asking the user to approve every Action. |
| [0004](docs/adr/0004-tool-calls-and-separate-report-writing.md) | Actions are native tool calls, and the Report is written in a separate streamed step. |
| [0005](docs/adr/0005-notes-instead-of-full-history.md) | The Agent sees its Notes, not the full text of every page it has read. |
| [0006](docs/adr/0006-write-ahead-steps-and-rerun-on-recovery.md) | Steps are saved before they run, and simply run again after a crash. |
| [0007](docs/adr/0007-storage-as-single-source-of-truth.md) | Storage is the single source of truth; the UI is a view of it. |
| [0008](docs/adr/0008-run-lifecycle.md) | One active Run at a time; limits end research instead of failing it; the lifecycle is one pure function. |
| [0009](docs/adr/0009-zod-contract-and-official-sdk.md) | The Action contract is defined once in zod, and the model is called through the official SDK. |
| [0010](docs/adr/0010-fresh-request-per-decision.md) | Every decision is a fresh, single-message request, not a growing conversation. |
| [0011](docs/adr/0011-quiet-live-updates.md) | Live progress is announced sparingly, and focus is never moved for the user. |
| [0012](docs/adr/0012-timeouts-single-retry-owner-circuit-breaker.md) | Every operation has a timeout, the loop alone owns retries, and repeated failures stop the Run. |
| [0013](docs/adr/0013-report-shown-only-when-complete.md) | The Report is streamed from the model but shown only when it is complete. |
| [0014](docs/adr/0014-search-in-a-tab.md) | Searches open the results page in a tab, the way a person searches, and that tab carries the user's DuckDuckGo cookies. |

## How I built this

I built this openly with [Claude Code](https://claude.com/claude-code). I wrote the spec, the glossary and the decision records with it first, split the work into tickets, and had it implement them one ticket at a time on separate branches, with a code review before each merge. The tests and decision records are how I kept the design mine: the behaviour described here is covered by tests, and every decision says what it rejected.

### Where I overruled or corrected the AI

- **The UI, above all ([ticket 22](.scratch/deep-research/issues/22-ui-polish.md)).** Once Claude had worked through the feature tickets, everything worked, but the UI was a disaster: no visual system, inconsistent spacing, no hierarchy, and everything in one long scroll. I ran a design critique on it and directed the fixes from there, one by one: design tokens, button variants, spacing, History in its own view, and the Step list folding away so the Report leads. Most of what you see in the panel comes from that pass.
- **The Report is shown only when it is complete ([ADR 0013](docs/adr/0013-report-shown-only-when-complete.md)).** The first design streamed the Report into the panel as it was written. The text jumped around under the reader: lines turned into headings and `[3` turned into a Citation after they had already been read. I decided the stream stays inside the engine and the Report appears once, whole.
- **Settings as their own view ([ticket 21](.scratch/deep-research/issues/21-settings-view.md)).** Settings were a section at the bottom of the panel's single scroll. I moved them into their own view behind a gear button, so the panel shows research or settings, never both.
- **Opera Neon.** The extension relied on Chrome's side panel API, which Opera Neon switches off, so there it did nothing at all. I had the same panel open in a tab wherever the side panel is missing.
- **The Report leads, not the input.** After a Run finished, Claude's layout kept the full composer, with the old question still in it, above the Report. Claude's first fix pushed the old Run down under the composer when starting new research; I had the composer replace it instead, with a way back. I also moved "New research" next to "Open full report", so nothing shifts when a Run ends.
- **No dead ends while a Run is active.** Claude's version let you open the composer during a Run, only to find Start disabled. Of the options we weighed, I rejected a disabled button with a tooltip (unreachable by keyboard) and chose hiding "New research" until the Run ends.
- **Testing by hand caught what 300+ tests didn't.** In Opera, a new Run sometimes failed to start right after Cancel. It was a race in the engine when the browser woke the service worker, made worse by a change Claude had just made that cleared the question before the Run had started. I also caught that a Run cancelled mid-research still ended its timeline on its last Step after Claude's first fix covered only one case.

## What would change for production

- **The loop moves to a server.** The vendor pays for the model, so the key and prompts can't ship in the browser, and rate limiting, abuse control and model choice must be central. The extension becomes the part that carries out Actions, over a two-way channel. The Agent interface is the seam: a `RemoteAgent` would replace the local Agents without changing the UI or the lifecycle ([ADR 0001](docs/adr/0001-client-driven-agent-loop.md)).
- **A licensed search API** in place of DuckDuckGo's HTML page, with a fallback provider.
- **The current page as context**, with its own privacy design: what is sent, when the user is asked, and what is never sent.
- **Runs stored on the server**, with a migration path for saved Runs.

## Development

| Command | What it does |
| --- | --- |
| `npm install` | Install dependencies. |
| `npm run build` | Type-check, then build the extension into `dist/`. |
| `npm run dev` | Rebuild `dist/` on every change (with inline source maps). Reload the extension in `chrome://extensions` to pick up changes. |
| `npm test` | Run the tests once (Vitest, jsdom, Testing Library). |
| `npm run test:watch` | Run the tests in watch mode. |
| `npm run typecheck` | Type-check without building. |

The tests drive the system through three seams ([SPEC.md, "Testing Decisions"](SPEC.md#testing-decisions)): the Run engine with a scripted Agent, a fake web, an in-memory Store, a controllable clock and a toggleable network; the UI rendered from a saved Run; and the own-key Agent fed recorded model responses and SDK errors. `npm test` never calls the real API. The opt-in live check (`*.live.test.ts`) runs only with `MEASURE_REPORT_THINKING=1` and an `ANTHROPIC_API_KEY`.
