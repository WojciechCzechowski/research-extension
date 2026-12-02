# 25: Thinking keeps the Report stream alive

**What to build:** Check against the real API whether the Report call emits thinking before text at the fixed `medium` effort, and for how long on each model. The engine fails writing after ~30s with no text (ADR 0012), and `writeReport` passes on only `text_delta` events, so a model that thinks for longer than that could fail with `agent_timeout` while it is still working. If that happens, count thinking (or any stream event) as activity for the silence timer without showing it to the user.

**Blocked by:** 24 (Report shown only when complete)

**Status:** built; not merged until the live check passes (`MEASURE_REPORT_THINKING=1 ANTHROPIC_API_KEY=… npx vitest run reportThinking.live`). It measures the first item and checks every model accepts the beta, which goes into every own-key Report request: a model that rejects it would fail every Report.

- [ ] Measure time to first `text_delta` and to first stream event of any kind for a Report on Haiku, Sonnet and Opus at `medium` effort. Not run yet: `src/background/byok/reportThinking.live.test.ts` does it with your own key, timing the plain stream without the beta as well as the fixed one. What we know without it: all three models think by default and hide it (`display: "omitted"`), and the SDK drops pings, so a long think sent no events at all. The fix was needed whatever the timings turn out to be.
- [x] If thinking can outlast the silence timeout, `writeReport` signals activity for thinking events and the engine's silence timer resets on it; text alone still makes up the Report
- [x] Seam 1 test: a Report stream that sends only activity for longer than the silence timeout, then text, completes instead of failing
- [x] ADR 0012 and SPEC say what counts as activity for the silence timeout
