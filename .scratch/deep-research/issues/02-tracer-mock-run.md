# 02: Tracer bullet: a mock Run end to end

**What to build:** In the side panel the user types a question and presses Start. A Run starts in Mock mode: a minimal MockAgent searches once, opens one fixture page, and calls `finish`. Each Step appears live in the panel, and when the Run finishes, a plain-text Report is saved and shown. This is the thinnest complete path through contract, lifecycle, engine, Store and UI, and it sets the testing pattern (Seam 1) for every later ticket.

**Blocked by:** 01 (Extension skeleton loads)

**Status:** ready-for-agent

- [ ] Contract module: zod schemas for the three Actions (`search`, `open_page`, `finish`), each with a required `notes` argument; the same schemas give the TypeScript types, runtime validation and the tools' JSON Schemas (ADR 0009)
- [ ] Minimal lifecycle: `running` → `writing` → `done`, written as a pure transition function over discriminated unions with an exhaustive switch (ticket 03 completes it)
- [ ] Run engine in the service worker depends only on the Agent, Web, Store, Clock and Network interfaces; Mock mode supplies fakes for all five
- [ ] Store on `chrome.storage.local`: one key per Run plus an index; every Run carries a `schemaVersion` and is validated on read
- [ ] An in-memory Store, controllable Clock and scripted Agent exist for tests
- [ ] Side panel: question form with a Start button, a live Step list ("Searching: …", "Reading: <title>"), and the Report as plain text
- [ ] Seam 1 test: construct the engine with fakes, start a Run, and assert on the saved Run (Steps with their Actions and Notes, status `done`, Report text)
- [ ] Code and tests use the glossary vocabulary (Run, Agent, Action, Step, Note, Report)
