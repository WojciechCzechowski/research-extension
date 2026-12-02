# Live progress is announced sparingly, and focus is never moved for the user

> Amended by ADR 0013: the Report region holds only a "Writing report…" line until the Report is complete.

The step list is a `role="log"` that doesn't announce itself, and the streaming **Report** is `aria-busy` and never announced while it is being written. Progress reaches screen-reader users through one visually hidden polite status region, which announces only short phase changes ("Searching", "Reading page 3 of 8", "Writing report", "Report ready, 6 sources") at most once every ~3 seconds. Fatal errors use `role="alert"`. Focus is never moved automatically; a "Go to report" control appears instead. A **Run** produces updates on its own timeline, often for minutes, so announcing every **Note** or every streamed word would bury the user, and moving focus would interrupt whatever they are doing.

## Considered Options

- **Make the step list and the Report live regions.** The obvious approach, and the one a future change is most likely to "fix" this back to. It reads out long **Notes** and the **Report** word by word as they arrive.
- **Move focus to the Report when it's ready.** Helpful only if the user is waiting idly; otherwise it takes them away from what they were doing.

Since ADR 0013 the Report is no longer streamed into the panel: the Report region holds one line while it is written, and the whole Report appears once it is done.
