import { describe, expect, it } from 'vitest';
import { RUN_SCHEMA_VERSION, type Run, type Step } from '../shared/run';
import { markdownFileName, reportToMarkdown } from './reportMarkdown';
import { TEST_AGENT } from '../test/testAgent';

const page = (url: string, title: string): Step => ({
  status: 'done',
  action: { name: 'open_page', url, notes: '' },
  startedAt: 0,
  finishedAt: 1,
  result: { type: 'page', title, text: 'text' },
});

function doneRun(report: string): Extract<Run, { status: 'done' }> {
  return {
    schemaVersion: RUN_SCHEMA_VERSION,
    agent: TEST_AGENT,
    id: 'r1',
    question: 'Ile energii produkują elektrownie pływowe?',
    createdAt: 0,
    status: 'done',
    language: 'pl',
    report,
    steps: [page('https://www.energy.example.org/tidal', 'Tidal [power] output'), page('https://b.example.org/x', 'Second')],
  };
}

describe('reportToMarkdown', () => {
  it('writes the question, the Report with its Citations and a numbered Sources list', () => {
    const markdown = reportToMarkdown(
      doneRun(['# Wyniki', 'La Rance daje **500 GWh** [1][2].', '- Pierwsza [1]', '- Druga [2, 9]'].join('\n\n')),
    );

    expect(markdown).toBe(
      [
        '# Ile energii produkują elektrownie pływowe?',
        '## Wyniki',
        'La Rance daje 500 GWh [1][2].',
        '- Pierwsza [1]\n- Druga [2][9]',
        '## Sources',
        '1. [Tidal \\[power\\] output](<https://www.energy.example.org/tidal>) (energy.example.org)\n2. [Second](<https://b.example.org/x>) (b.example.org)',
      ].join('\n\n') + '\n',
    );
  });

  it('puts the Report headings one level below the question without skipping levels', () => {
    const markdown = reportToMarkdown(doneRun('## A\n\n#### B\n\n# C'));
    expect(markdown).toContain('\n## A\n');
    expect(markdown).toContain('\n### B\n');
    expect(markdown).toContain('\n## C\n');
  });

  it('numbers ordered lists and leaves out Sources when none were read', () => {
    const run = { ...doneRun('1. eins\n2. zwei'), steps: [] };
    expect(reportToMarkdown(run)).toBe('# Ile energii produkują elektrownie pływowe?\n\n1. eins\n2. zwei\n');
  });
});

describe('markdownFileName', () => {
  it('names the file after the question', () => {
    expect(markdownFileName('Ile energii produkują elektrownie pływowe?')).toBe(
      'ile-energii-produkuja-elektrownie-pływowe.md',
    );
    expect(markdownFileName('???')).toBe('report.md');
  });
});
