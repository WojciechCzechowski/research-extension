# 05: Streaming Report with Citations and Sources

**What to build:** When research ends, the Report streams into the panel as it is written, with numbered Citations that link to a Sources list. Hovering or focusing a Citation previews the Source's title and domain. Each Source links to the original page (new tab) and back to where it was cited. The Report is in the language of the question. If rendering fails, the user still gets the plain text with a Copy button.

**Blocked by:** 04 (Happy-path fake web with Notes and failed Steps)

**Status:** ready-for-agent

- [ ] The Agent interface writes the Report as a text stream in a separate call from `finish` (ADR 0004); it receives all Notes plus capped excerpts of the Sources and emits plain text with `[n]` markers
- [ ] Report saves during streaming are throttled to about every 150 ms; the UI updates from storage
- [ ] Rendering turns model output into React elements (paragraphs, headings, lists, Citations) and never injects HTML; no Markdown library
- [ ] Headings are rebased so the Report starts one level below the heading it sits under (`h3` under the panel's `h2` "Report") with no skipped levels; the container's `lang` comes from `finish`'s `language`
- [ ] Citations are in-page links named "Source n: <title>"; the preview shows on hover and focus, can be dismissed with Esc and can be hovered over (WCAG 1.4.13)
- [ ] Each Source links to its page (marked "opens in new tab") and back to its Citation
- [ ] The Report region is `aria-busy` while streaming
- [ ] Each panel section has its own error boundary; a Report render failure shows the plain text with a Copy button
- [ ] Seam 2 tests render a saved Run and check Citations, Sources, heading levels, `lang` and the fallback, querying only by role and accessible name
