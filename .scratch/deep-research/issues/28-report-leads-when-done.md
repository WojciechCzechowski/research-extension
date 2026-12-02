# 28: The Run leads, the composer steps back

**What to build:** Once a Run is shown, the full composer above it keeps the last question in its field and pulls the eye away from the Report. The question is cleared from the field when a Run starts (it is already the Run's heading), and while a Run is shown the composer folds into one "New research" button. Choosing it opens the composer and puts focus in the question field. With no Run yet, or with a half-typed question, the composer is open as before.

**Blocked by:** none

**Status:** ready-for-agent

- [ ] Start clears the question field and its saved draft
- [ ] While a Run is shown (latest or reopened from History), the composer is folded into a "New research" button, unless the user opened it or a draft is waiting in it
- [ ] "New research" opens the composer and moves focus into the question field (the user asked for it, so ADR 0011 holds)
- [ ] A new Run, or a Run reopened from History, folds the composer again
- [ ] When Start folds the composer while focus is in it, focus goes to the new Run's question, so it is not lost
- [ ] While a Run is active, the opened composer still explains why Start is disabled
- [ ] Seam 2 tests: folded with a Run, open with none, open with a draft, New research focuses the field, Start clears the draft, focus after Start; axe still passes
