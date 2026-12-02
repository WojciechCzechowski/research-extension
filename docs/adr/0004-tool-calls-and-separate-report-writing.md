# Actions are tool calls, and the Report is written in a separate streamed step

> Amended by ADR 0013: the Report is still streamed from the model, but it is shown only when complete.

The **Agent** returns each **Action** as a native tool call (`search`, `open_page`, `finish`) with a JSON Schema, not as JSON written into free text. The arguments are still validated at runtime: an invalid call is retried once, then the **Run** fails with a clear error. `finish` only ends the research. The **Report** is then produced by a separate writing step that streams plain text with `[n]` **Citation** markers, so a **Run** goes `running → writing → done`.

## Considered Options

- **JSON in the model's text reply.** Relies on the prompt alone for the format. Malformed replies are frequent, especially when a long report has to be escaped inside a JSON string.
- **`finish` carries the whole Report.** One less step, but long text inside a structured argument is slow, breaks often, and can't be streamed, so the user would watch a spinner instead of the **Report** appearing.

## Consequences

Tool call → tool result is the same vocabulary a server-driven agent would use over a WebSocket, so the **Action** and **Step** types carry over unchanged if the loop moves to a server (see ADR 0001).

Current models reject forced tool choice (`tool_choice: any` / `tool` returns a 400). So requests use `tool_choice: auto` with `disable_parallel_tool_use: true`, `strict: true` on every tool, and a system prompt requiring exactly one tool call. A reply that contains no tool call is treated as an invalid **Action** and goes through the same retry-once path.

`finish` also carries the **Report**'s language as a BCP-47 tag (for example `"pl"`), which becomes the `lang` attribute of the **Report**'s container, so screen readers pronounce it correctly even when it differs from the UI language.
