import type { Action } from '../../shared/contract';
import { pageOf, type Step } from '../../shared/run';
import type { Agent, Clock, ReportBrief } from '../interfaces';
import { BLOCKED_URL, FIRST_QUERY, PAGE_URLS, SECOND_QUERY } from './fixtures';

const DECISION_DELAY_MS = 700;
const REPORT_WORD_DELAY_MS = 40;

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

    // Streamed a word at a time, as a real Agent's Report arrives.
    async *writeReport(brief) {
      for (const word of happyPathReport(brief).split(/(?<=\s)/)) {
        await clock.sleep(REPORT_WORD_DELAY_MS);
        yield word;
      }
    },
  };
}

const limitName = {
  steps: 'step limit',
  pages: 'page limit',
  time: 'time limit',
} as const;

// The Happy path Report, citing each fact's Source by the number the brief
// gives it, as a real Agent would. A Source that was not read is not cited.
function happyPathReport(brief: ReportBrief): string {
  const cite = (url: string) => {
    const source = brief.sources.find((candidate) => candidate.url === url);
    return source ? ` [${source.number}]` : '';
  };
  const energy = cite(PAGE_URLS.energy);
  const encyclopedia = cite(PAGE_URLS.encyclopedia);
  const ecology = cite(PAGE_URLS.ecology);

  return [
    `This Mock mode Report answers: "${brief.question}"`,
    ...(brief.stoppedAtLimit
      ? [
          `Research stopped at the ${limitName[brief.stoppedAtLimit]}, so this Report covers only what was gathered by then.`,
        ]
      : []),
    '## How much they produce',
    `Tidal power plants produce modest amounts of electricity. Worldwide they add up to only about 500 MW, a tiny share of global electricity${encyclopedia}.`,
    [
      `- La Rance in France, opened in 1966, has a capacity of 240 MW and produces about 500 GWh a year${energy}.`,
      `- Sihwa Lake in South Korea, opened in 2011, is the largest at 254 MW${encyclopedia}.`,
    ].join('\n'),
    `Their output is predictable, but only sites with a large tidal range are suitable${energy}.`,
    '## Effects on the environment',
    `A barrage across an estuary slows the water, traps sediment and changes the tidal flats where wading birds feed${ecology}. Newer tidal lagoons and underwater turbines affect the environment less, but produce less energy per site${ecology}.`,
  ].join('\n\n');
}
