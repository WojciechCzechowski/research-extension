# Every operation has a timeout, the loop alone owns retries, and repeated failures stop the Run

Every operation has an explicit timeout: a decision ~60s, a search ~20s (it renders the results page in a tab, ADR 0014), a page fetch ~10s, a tab fallback ~15s, and the **Report** stream fails if no activity arrives for ~30s. Activity is text, or progress from the model's hidden thinking: every model thinks before it writes, and at `medium` effort a long think could otherwise be taken for a stall. Thinking is never shown and never becomes part of the **Report**. Hidden thinking sends progress frames only with the `thinking-token-count` beta, which the Report request turns on; without it the SDK passes on nothing while the model thinks. A timeout is an ordinary failure. The agent loop is the only layer that retries: the SDK is configured with `maxRetries: 0` and an explicit timeout, and the loop retries retryable errors itself (respecting `retry-after`, at most 3 times with back-off) before failing the **Run** as retryable. Retrying in the loop means each attempt is a saved, visible **Step** ("Rate limited, retrying in 8s") and survives a service-worker restart. Leaving the SDK's own retries on as well would multiply attempts without the user seeing them.

The loop also stops wasting calls on a dead network. After 3 failed **Steps** in a row, the **Run** fails as retryable (`repeated_step_failures`). When the browser reports it is offline, the **Run** is `paused`. On each alarm wake-up (ADR 0006), the loop checks connectivity and continues automatically once the browser is back online.

## Considered Options

- **The SDK's built-in retries (2 by default) plus our own back-off.** Up to 9 hidden attempts, invisible in the step list and lost if the service worker restarts.
- **Default timeouts.** The SDK waits up to 10 minutes per request, which looks to the user like a spinner that never stops.
