import { describe, expect, it } from 'vitest';
import { TIMEOUTS } from '../../shared/limits';
import { models, type Model } from '../../shared/settings';
import type { ReportBrief } from '../interfaces';
import { createByokAgent } from './byokAgent';

// A measurement against the real API, not part of `npm test` (ticket 25). It
// writes one Report per model through the real own-key Agent and prints how
// long each took to send its first activity, its first thinking progress and
// its first text, and the longest wait between two chunks. It costs a few
// cents and needs your own key:
//
//   MEASURE_REPORT_THINKING=1 ANTHROPIC_API_KEY=sk-ant-... npx vitest run reportThinking.live
//
// It fails when a model goes quiet for longer than the silence timeout, or
// rejects the request (an unsupported beta would show up here).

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

describe.skipIf(!enabled)('Report thinking against the real API', () => {
  it.each(models)(
    '%s keeps the Report stream active',
    async (model: Model) => {
      const agent = createByokAgent({
        settings: async () => ({ apiKey, model }),
        reportKeyProblem: async (problem) => {
          throw new Error(`Key problem: ${problem}`);
        },
      });
      const start = performance.now();
      let last = start;
      let firstChunk: number | undefined;
      let firstThinking: number | undefined;
      let firstText: number | undefined;
      let longestGap = 0;
      let thinkingChunks = 0;
      let chars = 0;
      for await (const chunk of agent.writeReport({ ...brief, runId: `measure-${model}` })) {
        const now = performance.now();
        longestGap = Math.max(longestGap, now - last);
        last = now;
        firstChunk ??= now - start;
        if (chunk === '') {
          thinkingChunks++;
          firstThinking ??= now - start;
        } else {
          firstText ??= now - start;
          chars += chunk.length;
        }
      }
      const s = (ms: number | undefined) => (ms === undefined ? '-' : `${(ms / 1000).toFixed(1)}s`);
      console.log(
        `${model}: first activity ${s(firstChunk)}, first thinking ${s(firstThinking)}, ` +
          `first text ${s(firstText)}, longest gap ${s(longestGap)}, ` +
          `${thinkingChunks} thinking chunks, ${chars} chars, total ${s(performance.now() - start)}`,
      );
      expect(chars).toBeGreaterThan(0);
      expect(longestGap).toBeLessThan(TIMEOUTS.reportSilenceMs);
    },
    5 * 60_000,
  );
});
