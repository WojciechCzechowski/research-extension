import { describe, expect, it } from 'vitest';
import { TIMEOUTS } from '../../shared/limits';
import { models, type Model } from '../../shared/settings';
import type { ReportBrief } from '../interfaces';
import Anthropic from '@anthropic-ai/sdk';
import { createByokAgent } from './byokAgent';
import { REPORT_SYSTEM_PROMPT, reportMessage } from './prompts';

// A measurement against the real API, not part of `npm test` (ticket 25). For
// each model it writes the Report twice and prints the timings:
// - the plain request, without the thinking-progress beta, as the SDK streams
//   it: time to the first event of any kind, to the first text, and the
//   longest wait between two events before the text. This is what the Report
//   stream looked like before ticket 25.
// - through the real own-key Agent, beta on: the longest wait between two
//   chunks, which must stay under the silence timeout. A model that rejects
//   the beta fails here.
// It costs well under a dollar and needs your own key:
//
//   MEASURE_REPORT_THINKING=1 ANTHROPIC_API_KEY=sk-ant-... npx vitest run reportThinking.live

// Tests run under Node, but the project has no Node types.
const env = (globalThis as { process?: { env: Record<string, string | undefined> } }).process?.env ?? {};
const apiKey = env.ANTHROPIC_API_KEY;
const enabled = env.MEASURE_REPORT_THINKING === '1' && Boolean(apiKey);

const source = (number: number, topic: string) => ({
  number,
  url: `https://example.org/tidal/${number}`,
  title: `Tidal power: ${topic}`,
  excerpt: `${topic}. `.repeat(40),
});

const brief: ReportBrief = {
  runId: 'measure',
  question: 'How much electricity do tidal power plants produce, and how does it compare with wind and solar?',
  language: 'en',
  notes: [
    'La Rance (France, 240 MW) has produced about 500 GWh a year since 1966 [1].',
    'Sihwa Lake (South Korea, 254 MW) is the largest tidal plant and makes about 550 GWh a year [2].',
    'Tidal capacity worldwide is about 0.5 GW, against more than 1,000 GW each of wind and solar [3].',
    'Tidal output is predictable years ahead, unlike wind and solar [4].',
    'MeyGen in Scotland has exported over 50 GWh from tidal stream turbines [5].',
    'Capacity factors are about 20-30% for barrages [6].',
  ],
  sources: [
    source(1, 'La Rance output'),
    source(2, 'Sihwa Lake'),
    source(3, 'Global capacity'),
    source(4, 'Predictability'),
    source(5, 'MeyGen'),
    source(6, 'Capacity factors'),
  ],
};

const seconds = (ms: number | undefined) => (ms === undefined ? '-' : `${(ms / 1000).toFixed(1)}s`);

// Times a stream of items: the first one, the first that `isText`, and the
// longest wait between two items before that text.
async function timed<T>(items: AsyncIterable<T>, isText: (item: T) => boolean) {
  const start = performance.now();
  let last = start;
  let first: number | undefined;
  let firstText: number | undefined;
  let longestGapBeforeText = 0;
  let longestGap = 0;
  for await (const item of items) {
    const now = performance.now();
    longestGap = Math.max(longestGap, now - last);
    if (firstText === undefined) longestGapBeforeText = Math.max(longestGapBeforeText, now - last);
    last = now;
    first ??= now - start;
    if (firstText === undefined && isText(item)) firstText = now - start;
  }
  return { first, firstText, longestGapBeforeText, longestGap, total: performance.now() - start };
}

describe.skipIf(!enabled)('Report thinking against the real API', () => {
  it.each(models)(
    '%s keeps the Report stream active',
    async (model: Model) => {
      const client = new Anthropic({ apiKey, dangerouslyAllowBrowser: true, maxRetries: 0 });
      const plain = await timed(
        client.messages.stream({
          model,
          max_tokens: 32_000,
          output_config: { effort: 'medium' },
          system: REPORT_SYSTEM_PROMPT,
          messages: [{ role: 'user', content: reportMessage(brief) }],
        }),
        (event) => event.type === 'content_block_delta' && event.delta.type === 'text_delta',
      );
      console.log(
        `${model} without the beta: first event ${seconds(plain.first)}, first text ${seconds(plain.firstText)}, ` +
          `longest gap before text ${seconds(plain.longestGapBeforeText)}, total ${seconds(plain.total)}`,
      );

      const agent = createByokAgent({
        settings: async () => ({ apiKey, model }),
        reportKeyProblem: async (problem) => {
          throw new Error(`Key problem: ${problem}`);
        },
      });
      let report = '';
      const chunks = agent.writeReport({ ...brief, runId: `measure-${model}` });
      const withBeta = await timed(
        (async function* () {
          for await (const chunk of chunks) {
            report += chunk;
            yield chunk;
          }
        })(),
        (chunk) => chunk !== '',
      );
      console.log(
        `${model} through the Agent: first activity ${seconds(withBeta.first)}, first text ${seconds(withBeta.firstText)}, ` +
          `longest gap ${seconds(withBeta.longestGap)}, total ${seconds(withBeta.total)}`,
      );
      expect(report.length).toBeGreaterThan(0);
      expect(withBeta.longestGap).toBeLessThan(TIMEOUTS.reportSilenceMs);
    },
    10 * 60_000,
  );
});
