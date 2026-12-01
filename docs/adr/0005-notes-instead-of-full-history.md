# The Agent sees Notes, not the full text of every page it has read

Every tool call carries a required `notes` argument: what the **Agent** learned from the previous result that matters for the question. On each turn the **Agent** gets the question, the earlier **Steps** reduced to their **Action** and **Notes**, and the full text of only the latest page (capped as a safety limit). The full extracted text of every page is still stored in its **Step**, and the report-writing step gets all **Notes** plus capped excerpts of the **Sources** it cites. This keeps context growth at a short paragraph per **Step** instead of a whole page, so cost and latency don't grow with the square of the step count and long **Runs** don't hit the context limit.

## Considered Options

- **Send the full history every turn.** Simplest, but resends 40–120k tokens per decision on a typical **Run** and eventually overflows the context.
- **Cap each page's text.** Blunt: facts deeper in a long page are lost.
- **Summarize each page with a separate model call.** One extra call per page, adding latency, cost and another way to fail.

## Consequences

The **Agent** can leave out a detail it later needs. It can recover by opening the same URL again, which the provenance check allows (see ADR 0003).
