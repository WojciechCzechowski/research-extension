# 03: Full Run lifecycle and transition-table test

**What to build:** The Run lifecycle covers every state and transition in SPEC.md's table, as one pure function, with a table-driven test that reads as documentation of the state machine. A reviewer can check the state machine at a glance (ADR 0008).

**Blocked by:** 02 (Tracer bullet: a mock Run end to end)

**Status:** done

- [x] States `running`, `writing`, `done`, `cancelled`, `failed`, `interrupted`, `paused` as discriminated unions; the switch is exhaustive (adding a state fails type-checking until it is handled)
- [x] The Run records which phase (`running` or `writing`) it was in when it stopped; `paused`, `interrupted` and retryable `failed` return to that phase
- [x] `failed` carries `{ code, retryable }`; Resume from `failed` is only accepted when `retryable` is true
- [x] Table-driven test with one row per transition in the SPEC table, plus rows for rejected transitions (e.g. Resume from `done`, Cancel from `done`, Resume from non-retryable `failed`)
- [x] Only one active Run at a time is enforced by the engine (starting a second Run while one is active is rejected)
