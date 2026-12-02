# 25: Thinking keeps the Report stream alive

**What to build:** Check against the real API whether the Report call emits thinking before text at the fixed `medium` effort, and for how long on each model. The engine fails writing after ~30s with no text (ADR 0012), and `writeReport` passes on only `text_delta` events, so a model that thinks for longer than that could fail with `agent_timeout` while it is still working. If that happens, count thinking (or any stream event) as activity for the silence timer without showing it to the user.

**Blocked by:** 24 (Report shown only when complete)

**Status:** to do

- [ ] Measure time to first `text_delta` and to first stream event of any kind for a Report on Haiku, Sonnet and Opus at `medium` effort
- [ ] If thinking can outlast the silence timeout, `writeReport` signals activity for thinking events and the engine's silence timer resets on it; text alone still makes up the Report
- [ ] Seam 1 test: a Report stream that sends only activity for longer than the silence timeout, then text, completes instead of failing
- [ ] ADR 0012 and SPEC say what counts as activity for the silence timeout
