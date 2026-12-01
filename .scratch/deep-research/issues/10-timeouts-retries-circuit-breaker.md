# 10: Timeouts, retries, circuit breaker, rate-limited scenario

**What to build:** Slow or failing work never looks frozen and never wastes money. Timeouts end stuck work, rate limits back off and then fail as retryable, and 3 failed Steps in a row stop the Run with a reason. Fatal errors are explained in plain language with what the user can do, and Resume is offered only when retrying can help. The "Rate limited" Mock scenario shows this path (ADR 0012).

**Blocked by:** 09 (Recovery)

**Status:** ready-for-agent

- [ ] Timeouts via the Clock: decision ~60s, search ~10s, page fetch ~10s, report stream fails after ~30s with no text
- [ ] Rate limits retried 3 times with back-off respecting `retry-after`, then `failed` with `rate_limited` (retryable); one place owns retries
- [ ] `agent_timeout`, `connection_error` and `repeated_step_failures` (3 failed Steps in a row) fail the Run as retryable
- [ ] Every user-facing error says what happened and what the user can do; fatal errors use `role="alert"`
- [ ] Resume is shown only for retryable failures and continues from the recorded phase
- [ ] The Rate limited scenario is selectable: three 429s lead to `failed` (retryable) with Resume
- [ ] Seam 1 tests: rate limited scenario, decision timeout, stalled report stream, circuit breaker; Seam 2 test: alert text and Resume visibility
