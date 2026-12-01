# 14: BYOKAgent

**What to build:** With their own key, the user runs real research with a real model. The Agent decides each Action through the Anthropic SDK and writes the Report as a stream. An invalid key is reported next to the key field with what to do, and a refusal ends the Run with a clear, non-retryable reason. The provider stays isolated behind the Agent interface.

**Blocked by:** 08 (Invalid-reply retry), 10 (Timeouts, retries), 13 (Settings)

**Status:** ready-for-agent

- [ ] `@anthropic-ai/sdk` with `dangerouslyAllowBrowser: true`, `maxRetries: 0`, explicit timeouts
- [ ] Default model `claude-opus-5-5` with `effort: "medium"` set explicitly; Sonnet 5.5 and Haiku 5.5 selectable
- [ ] Each decision is a fresh single-message request (ADR 0010): question, earlier Steps as Action plus Note, full text of only the latest page (capped, delimited, marked untrusted); stable prefix cached
- [ ] Tools from the contract module with `strict: true`, `tool_choice: auto`, `disable_parallel_tool_use: true`, and a system prompt requiring exactly one tool call
- [ ] Server-side refusal fallback enabled (`fallbacks: "default"` with the `server-side-fallback-2026-07-01` beta); `stop_reason` checked before reading content; a final refusal → `refused`, not retryable
- [ ] SDK errors map to Run errors: rate limit and connection → retryable; authentication → `auth_failed`, shown next to the key field
- [ ] Seam 3 tests with recorded responses and SDK errors: valid tool call → Action; text only → invalid reply; refusal → `refused`; 429 → retryable; 401 → `auth_failed`. This is the only test that knows about the provider
