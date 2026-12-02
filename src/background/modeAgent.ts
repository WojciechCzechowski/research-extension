import type { Mode } from '../shared/settings';
import type { Agent } from './interfaces';

// Hands each Run to the Agent of the mode chosen when it first needed one: the
// MockAgent in Mock mode, BYOKAgent with an own key. Like the Mock scenario, a
// Run keeps its mode while this service worker lives, so changing the setting
// affects only the next Run; after a restart the setting is read again.
export function createModeAgent(agents: Record<Mode, Agent>, modeOf: () => Promise<Mode>): Agent {
  const modeByRun = new Map<string, Mode>();
  const agentFor = async (runId: string) => {
    const mode = modeByRun.get(runId) ?? (await modeOf());
    modeByRun.set(runId, mode);
    return agents[mode];
  };
  return {
    async decide(run) {
      return (await agentFor(run.id)).decide(run);
    },
    async *writeReport(brief) {
      yield* (await agentFor(brief.runId)).writeReport(brief);
    },
  };
}
