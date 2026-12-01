// One-way commands from the UI to the service worker (ADR 0007).
// The UI never waits for a reply: the result shows up in storage, and the UI
// re-renders from chrome.storage.onChanged.
//
// `ping` only exists to prove the round trip in the skeleton. The Run commands
// (`start`, `cancel`, `resume`) replace it in later tickets.

export type Command = { type: 'ping' };

export function isCommand(message: unknown): message is Command {
  return (
    typeof message === 'object' &&
    message !== null &&
    (message as { type?: unknown }).type === 'ping'
  );
}

export function sendCommand(command: Command): void {
  chrome.runtime.sendMessage(command).catch((error: unknown) => {
    // Nothing to recover here: a lost command simply never changes storage.
    console.error('Command was not delivered', command, error);
  });
}
