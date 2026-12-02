# 08: Invalid-reply retry and its scenario

**What to build:** When the Agent replies with text instead of a tool call (or a call that fails validation), the reply is retried once and the Run recovers. A second consecutive failure fails the Run with `invalid_agent_reply`, which is not retryable. The "Invalid reply" Mock scenario shows the recovery.

**Blocked by:** 07 (Discovered URL check, scenario picker)

**Status:** done

- [x] A reply with no tool call or failing zod validation is retried once
- [x] A second failure moves the Run to `failed` with `invalid_agent_reply`, `retryable: false`
- [x] The Invalid reply scenario is selectable and recovers after one retry
- [x] Seam 1 tests: recovery after one bad reply; failure after two
