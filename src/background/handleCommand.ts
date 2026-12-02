import type { Command } from '../shared/commands';
import type { RunEngine } from './engine';

// Maps each one-way command from the UI onto the Run engine.
export async function handleCommand(command: Command, engine: RunEngine): Promise<void> {
  switch (command.type) {
    case 'start':
      await engine.startRun(command.question);
      return;
    case 'writeNow':
      await engine.writeNow();
      return;
    case 'cancel':
      await engine.cancel();
      return;
    case 'resume':
      await engine.resume(command.runId);
      return;
  }
}
