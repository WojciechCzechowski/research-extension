# Claude Research browser extension

A Manifest V3 extension that researches a question on the web and writes a cited report. See [SPEC.md](SPEC.md) for what it does and [docs/adr/](docs/adr/) for why it is built this way.

## Development

Needs Node 20+ and Chrome 116 or later.

| Command | What it does |
| --- | --- |
| `npm install` | Install dependencies. |
| `npm run build` | Type-check, then build the extension into `dist/`. |
| `npm run dev` | Rebuild `dist/` on every change (with inline source maps). Reload the extension in `chrome://extensions` to pick up changes. |
| `npm test` | Run the tests once (Vitest, jsdom, Testing Library). |
| `npm run test:watch` | Run the tests in watch mode. |
| `npm run typecheck` | Type-check without building. |

To load it: run `npm run build`, open `chrome://extensions`, turn on **Developer mode**, choose **Load unpacked** and select the `dist/` folder. Click the extension's toolbar button to open the side panel.

In Opera Neon, which has the side panel API switched off, the same panel opens in a tab instead. Loading it there shows the warning "Permission 'sidePanel' is unknown"; it is harmless.

## Shortcuts taken

This is a prototype, and speed of delivery came first. These limits are deliberate, not oversights:

- **One research at a time.** Only one Run can be active. The Start button is disabled while a Run is in progress, and there is no queue. Running several in parallel would multiply model cost, rate-limit errors and UI complexity, so it was left out ([ADR 0008](docs/adr/0008-run-lifecycle.md)).
- **A tab instead of a side panel where there is none.** Browsers without `chrome.sidePanel` (Opera Neon) get the panel page in an ordinary tab, not in Opera's own sidebar (`sidebar_action`). It works the same, but it is not docked beside the page being read.
