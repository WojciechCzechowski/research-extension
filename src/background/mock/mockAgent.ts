import type { Action } from '../../shared/contract';
import { pageOf, type Run } from '../../shared/run';
import type { Agent, Clock } from '../interfaces';

const DECISION_DELAY_MS = 700;
const REPORT_CHUNK_DELAY_MS = 120;

// A minimal scripted Agent: search once, open the first result, finish.
// It decides from the Run alone, like a real Agent. Ticket 04 replaces this
// script with the Mock scenarios.
export function createMockAgent(clock: Clock): Agent {
  function nextAction(run: Run): Action {
    const lastStep = run.steps.at(-1);
    if (!lastStep) return { name: 'search', query: run.question, notes: '' };

    if (lastStep.status === 'done' && lastStep.result.type === 'search') {
      const first = lastStep.result.results[0];
      if (first) {
        return {
          name: 'open_page',
          url: first.url,
          notes: `"${first.title}" looks most relevant.`,
        };
      }
    }

    // The fixture page is short, so the Note keeps all of it.
    const page = pageOf(lastStep);
    return {
      name: 'finish',
      language: 'en',
      notes: page ? `"${page.title}" says: ${page.text}` : 'Nothing useful was found.',
    };
  }

  return {
    async decide(run) {
      await clock.sleep(DECISION_DELAY_MS);
      return nextAction(run);
    },

    // Written from the Notes, as a real Agent's Report is (ADR 0005).
    async *writeReport(run) {
      const notes = run.steps.map((step) => step.action.notes).filter((note) => note !== '');
      const report = `This is a Mock mode Report for: "${run.question}"\n\n` + notes.join('\n\n');

      for (const sentence of report.split(/(?<=\. )/)) {
        await clock.sleep(REPORT_CHUNK_DELAY_MS);
        yield sentence;
      }
    },
  };
}
