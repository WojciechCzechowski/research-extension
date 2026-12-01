# Deep Research browser extension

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
