# Claude Research

A browser extension that answers a research question by browsing the web on the user's behalf, step by step, and writing a report with cited sources.

## Language

**Run**:
One attempt to answer one research question, from start to its final status, with everything it did along the way.
_Avoid_: research, job, session, research record

**Agent**:
The part that looks at a **Run** and decides its next **Action**. It decides and never carries anything out itself.
_Avoid_: brain, model, LLM, bot

**Action**:
A single instruction from the **Agent**: search, open a page, or finish researching so the **Report** can be written.
_Avoid_: command, instruction, tool call, task

**Step**:
One **Action** that was carried out within a **Run**, together with its outcome (a result or a failure).
_Avoid_: event, iteration, turn

**Report**:
The final written answer of a finished **Run**, whose claims point to **Sources** through **Citations**.
_Avoid_: summary, answer, result

**Source**:
A web page the **Run** read and that the **Report** relies on.
_Avoid_: reference, link, page

**Citation**:
A numbered marker in a **Report** that points to one **Source**.
_Avoid_: footnote, reference

**Discovered URL**:
A URL that one of the **Run**'s searches returned. A **Run** may open only its own **Discovered URLs**.
_Avoid_: allowed URL, whitelist, candidate

**Excluded domain**:
A site the user has marked as off-limits for using their logged-in session during a **Run**.
_Avoid_: blocklist, blacklist, private site

**Note**:
What the **Agent** chose to keep from a **Step**'s result, in its own words. It is the **Agent**'s only memory of earlier pages.
_Avoid_: summary, takeaway, memory
