import { z } from 'zod';

// One-way commands from the UI to the service worker (ADR 0007).
// The UI never waits for a reply: the result shows up in storage, and the UI
// re-renders from chrome.storage.onChanged.

const commandSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('start'), question: z.string().trim().min(1) }),
  z.object({ type: z.literal('writeNow') }),
  z.object({ type: z.literal('cancel') }),
  // Resume an `interrupted` or retryable `failed` Run (ADR 0006, ADR 0008).
  z.object({ type: z.literal('resume'), runId: z.string().min(1) }),
]);

export type Command = z.infer<typeof commandSchema>;

export function parseCommand(message: unknown): Command | undefined {
  const parsed = commandSchema.safeParse(message);
  return parsed.success ? parsed.data : undefined;
}

export function sendCommand(command: Command): void {
  chrome.runtime.sendMessage(command).catch((error: unknown) => {
    // Nothing to recover here: a lost command simply never changes storage.
    console.error('Command was not delivered', command, error);
  });
}
