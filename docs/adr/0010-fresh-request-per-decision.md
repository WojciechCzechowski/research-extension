# Every decision is a fresh, single-message request, not a growing conversation

Each time the **Agent** decides, `BYOKAgent` sends one user message built from the **Run** (the question, earlier **Steps** as **Actions** with their **Notes**, and the latest page) and expects one tool call back. Nothing from earlier responses is replayed. This follows from ADR 0005, which rewrites earlier pages into **Notes** between turns. Current models tie their reasoning blocks to the exact conversation that produced them and check that replayed history isn't edited, so a rewritten multi-turn conversation would break that check. A fresh request has no history to rewrite. The stable prefix (system prompt and tool definitions) is cached across the turns of a **Run**.

## Considered Options

- **A multi-turn tool-use conversation** (assistant tool call → user tool result, appended each turn). The standard pattern, and cache-friendly, but the conversation grows by a whole page per **Step** and can't be shortened into **Notes** without editing replayed history.
