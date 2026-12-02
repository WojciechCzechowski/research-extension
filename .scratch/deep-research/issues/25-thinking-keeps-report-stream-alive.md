# 25: Thinking keeps the Report stream alive

**What to build:** Check against the real API whether the Report call emits thinking before text at the fixed `medium` effort, and for how long on each model. The engine fails writing after ~30s with no text (ADR 0012), and `writeReport` passes on only `text_delta` events, so a model that thinks for longer than that could fail with `agent_timeout` while it is still working. If that happens, count thinking (or any stream event) as activity for the silence timer without showing it to the user.

**Blocked by:** 24 (Report shown only when complete)

**Status:** done. The live check (`MEASURE_REPORT_THINKING=1 ANTHROPIC_API_KEY=… npx vitest run reportThinking.live`) passed on all three models on 2026-12-02, so every model accepts the beta.

- [x] Measure time to first `text_delta` and to first stream event of any kind for a Report on Haiku, Sonnet and Opus at `medium` effort. Measured on 2026-12-02 with a six-Source Report (`reportThinking.live.test.ts`):

  | Model | Without the beta: first event / first text / longest gap before text | Through the Agent, beta on: first activity / first text / longest gap |
  | --- | --- | --- |
  | Opus 5.5 | 1.2s / 5.5s / 4.3s | 0.8s / 4.5s / 1.2s |
  | Sonnet 5.5 | 0.6s / 0.6s / 0.6s | 0.6s / 0.6s / 0.6s |
  | Haiku 5.5 | 0.5s / 3.2s / 2.7s | 0.6s / 2.9s / 1.1s |

  On this brief, no model thought anywhere near the 30s timeout, so the original failure did not show. A longer brief or a harder question can make a model think for longer, and before the fix that think arrived as one silent gap. With the beta, the longest gap stays around a second however long the model thinks.
- [x] If thinking can outlast the silence timeout, `writeReport` signals activity for thinking events and the engine's silence timer resets on it; text alone still makes up the Report
- [x] Seam 1 test: a Report stream that sends only activity for longer than the silence timeout, then text, completes instead of failing
- [x] ADR 0012 and SPEC say what counts as activity for the silence timeout
