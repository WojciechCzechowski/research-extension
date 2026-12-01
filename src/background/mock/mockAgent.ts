import type { Action } from '../../shared/contract';
import type { Run } from '../../shared/run';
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

    const page =
      lastStep.status === 'done' && lastStep.result.type === 'page' ? lastStep.result : undefined;
    return {
      name: 'finish',
      language: 'en',
      notes: page ? `Read "${page.title}".` : 'Nothing useful was found.',
    };
  }

  return {
    async decide(run) {
      await clock.sleep(DECISION_DELAY_MS);
      return nextAction(run);
    },

    async *writeReport(run) {
      const pages = run.steps.flatMap((step) =>
        step.status === 'done' && step.result.type === 'page' ? [step.result] : [],
      );
      const report =
        `This is a Mock mode Report for: "${run.question}"\n\n` +
        (pages.length > 0
          ? pages.map((page) => `From "${page.title}": ${page.text}`).join('\n\n')
          : 'No pages were read, so there is nothing to report.');

      for (const sentence of report.split(/(?<=\. )/)) {
        await clock.sleep(REPORT_CHUNK_DELAY_MS);
        yield sentence;
      }
    },
  };
}
