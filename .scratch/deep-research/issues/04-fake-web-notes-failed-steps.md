# 04: Happy-path fake web with Notes and failed Steps

**What to build:** The Happy path Mock scenario runs fully: 2 searches and 4 pages, one of which returns 403. The user sees each finished Step with the Agent's Note, the failed page shown as "✕ Blocked: the site refused access", the Run carrying on past it, and progress against the limits ("Page 3 of 8").

**Blocked by:** 02 (Tracer bullet: a mock Run end to end)

**Status:** ready-for-agent

- [ ] Mock Web: `search(query)` returns ranked fixture results (title, URL, snippet); `readPage(url)` returns extracted text and title from bundled fixture pages, or a typed failure
- [ ] Step failures are recorded on the Step and passed to the Agent; the Run continues
- [ ] MockAgent runs the Happy path script with realistic delays; deterministic and works offline
- [ ] Each finished Step shows its Note; failed Steps show an icon and a plain-language reason (not colour alone)
- [ ] Progress against the step and page limits is shown
- [ ] A message appears when a Step takes longer than ~20s ("Taking longer than usual. You can wait or write the report now")
- [ ] Seam 1 test for the Happy path scenario: the saved Run has the expected Steps, Notes, one `page_blocked` failure and status `done`
