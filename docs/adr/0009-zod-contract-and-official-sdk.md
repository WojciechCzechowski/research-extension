# The Action contract is defined once in zod, and the model is called through the official SDK

Each **Action** is a zod schema. That one definition gives the TypeScript type, the runtime validation of the model's tool calls, and the tool's JSON Schema, so the three can't drift apart. `BYOKAgent` calls the model through `@anthropic-ai/sdk` with `dangerouslyAllowBrowser: true`, which sends the header required for calls made directly from a browser. This is acceptable only because the key belongs to the user. The SDK's typed errors map straight onto our error model (rate limit and connection errors are retryable, authentication errors are fatal), and its streaming helpers drive the report-writing step.

## Considered Options

- **Raw `fetch` with a hand-written SSE parser** (chosen first, then reversed). Fewer dependencies, but about 100 lines of protocol code to write and test, and errors that have to be classified from status codes by hand.
- **Hand-written type guards and JSON Schemas.** No dependency, but three copies of the contract that drift apart.
