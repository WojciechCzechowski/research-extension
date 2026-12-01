import type { Action } from '../../shared/contract';
import { pageOf, type Step } from '../../shared/run';
import type { Agent, Clock } from '../interfaces';
import { BLOCKED_URL, FIRST_QUERY, PAGE_URLS, SECOND_QUERY } from './fixtures';

const DECISION_DELAY_MS = 700;
const REPORT_CHUNK_DELAY_MS = 120;

// What the Agent does after each Step of the Happy path scenario. Like a real
// Agent it decides from the Run alone: the script is indexed by how many
// Steps there are, and every Note is written about the previous Step's result.
const script: Array<(notes: string) => Action> = [
  (notes) => ({ name: 'search', query: FIRST_QUERY, notes }),
  (notes) => ({ name: 'open_page', url: PAGE_URLS.energy, notes }),
  (notes) => ({ name: 'open_page', url: BLOCKED_URL, notes }),
  (notes) => ({ name: 'open_page', url: PAGE_URLS.encyclopedia, notes }),
  (notes) => ({ name: 'search', query: SECOND_QUERY, notes }),
  (notes) => ({ name: 'open_page', url: PAGE_URLS.ecology, notes }),
  (notes) => ({ name: 'finish', language: 'en', notes }),
];

// The Note is what the Agent keeps from the previous Step (ADR 0005).
function noteAbout(step: Step | undefined): string {
  if (!step) return '';
  if (step.status === 'failed')
    return step.failure.code === 'page_blocked'
      ? 'That page refused access, so it cannot be used.'
      : 'That page could not be read, so it cannot be used.';
  if (step.status === 'pending') return '';
  if (step.result.type === 'search') {
    const [first] = step.result.results;
    return first
      ? `${step.result.results.length} results; "${first.title}" looks most relevant.`
      : 'Nothing came back for that search.';
  }
  const page = pageOf(step);
  // The fixture pages are short, so the Note keeps all of their text.
  return page ? `"${page.title}" says: ${page.text}` : '';
}

export function createMockAgent(clock: Clock): Agent {
  return {
    async decide(run) {
      await clock.sleep(DECISION_DELAY_MS);
      const next = script[run.steps.length] ?? script.at(-1);
      if (!next) throw new Error('The Mock script is empty');
      return next(noteAbout(run.steps.at(-1)));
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
