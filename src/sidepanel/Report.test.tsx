import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { RUN_INDEX_KEY, RUN_SCHEMA_VERSION, runKey, type Run, type Step } from '../shared/run';
import { installFakeChrome } from '../test/fakeChrome';
import { SidePanel } from './SidePanel';
import { TEST_AGENT } from '../test/testAgent';

// Seam 2: the panel renders a saved Run's Report, its Citations and Sources.

const QUESTION = 'Ile energii produkują elektrownie pływowe?';

function readStep(url: string, title: string): Step {
  return {
    status: 'done',
    action: { name: 'open_page', url, notes: '' },
    startedAt: 0,
    finishedAt: 1,
    result: { type: 'page', title, text: `${title} text.` },
  };
}

const steps: Step[] = [
  readStep('https://www.energy.example.org/tidal', 'Tidal power output'),
  readStep('https://encyclopedia.example.org/tidal', 'Tidal power - Encyclopedia'),
  {
    status: 'done',
    action: { name: 'finish', language: 'pl', notes: '' },
    startedAt: 2,
    finishedAt: 3,
    result: { type: 'finish' },
  },
];

const REPORT = [
  '# Wyniki',
  'La Rance produkuje około 500 GWh rocznie [1]. Sihwa ma 254 MW [2][9].',
  '### Szczegóły',
  '- Pierwsza elektrownia [1]',
  '- Największa elektrownia [2]',
  '## Wpływ na środowisko',
  'Zapory zmieniają ujścia rzek.',
].join('\n\n');

function doneRun(report = REPORT): Run {
  return {
    schemaVersion: RUN_SCHEMA_VERSION,
    agent: TEST_AGENT,
    id: 'r1',
    question: QUESTION,
    createdAt: 0,
    status: 'done',
    language: 'pl',
    report,
    steps,
  };
}

async function showRun(run: Run) {
  const { storage } = installFakeChrome();
  await storage.set({ [runKey(run.id)]: run, [RUN_INDEX_KEY]: [run.id] });
  render(<SidePanel />);
  return { storage, report: await screen.findByRole('region', { name: 'Report' }) };
}

describe('Report', () => {
  it('nests the headings under the Report heading, from h3, with no skipped levels', async () => {
    const { report } = await showRun(doneRun());

    const levels = (level: number) =>
      within(report)
        .queryAllByRole('heading', { level })
        .map((heading) => heading.textContent);
    expect(levels(1)).toEqual([]);
    expect(levels(2)).toEqual(['Report']);
    expect(levels(3)).toEqual(['Wyniki']);
    expect(levels(4)).toEqual(['Szczegóły', 'Wpływ na środowisko']);
    expect(levels(5)).toEqual([]);
  });

  it("declares the Report's language from finish", async () => {
    const { report } = await showRun(doneRun());

    expect(report.getAttribute('lang')).toBe('pl');
    // The panel's own heading stays in the UI language.
    expect(within(report).getByRole('heading', { name: 'Report' }).getAttribute('lang')).toBe('en');
  });

  it('renders paragraphs and lists as elements, never as injected HTML', async () => {
    const { report } = await showRun(doneRun('Tekst <img src=x onerror=alert(1)> [1]'));

    expect(within(report).queryByRole('img')).toBeNull();
    expect(report.textContent).toContain('Tekst <img src=x onerror=alert(1)>');
  });

  it('renders lists', async () => {
    const { report } = await showRun(doneRun());

    const items = within(within(report).getByRole('list')).getAllByRole('listitem');
    expect(items.map((item) => item.textContent)).toEqual([
      'Pierwsza elektrownia [1]',
      'Największa elektrownia [2]',
    ]);
  });

  it('links each Citation to its Source, named with the Source title', async () => {
    const { report } = await showRun(doneRun());

    const citations = within(report).getAllByRole('link', { name: /^Source \d+:/ });
    expect(citations.map((link) => link.getAttribute('aria-label'))).toEqual([
      'Source 1: Tidal power output',
      'Source 2: Tidal power - Encyclopedia',
      'Source 1: Tidal power output',
      'Source 2: Tidal power - Encyclopedia',
    ]);
    const sources = screen.getByRole('region', { name: 'Sources' });
    const target = citations[0]?.getAttribute('href')?.slice(1) ?? '';
    expect(within(sources).getAllByRole('listitem')[0]?.id).toBe(target);
    // A marker with no matching Source stays plain text.
    expect(report.textContent).toContain('[9]');
    expect(within(report).queryByRole('link', { name: /Source 9/ })).toBeNull();
  });

  it("previews a Citation's Source on hover and focus, can be hovered, and Esc dismisses it", async () => {
    const { report } = await showRun(doneRun());
    const citation = within(report).getAllByRole('link', { name: 'Source 2: Tidal power - Encyclopedia' })[0];
    if (!citation) throw new Error('expected a Citation');

    fireEvent.focus(citation);
    const preview = screen.getByRole('tooltip');
    expect(preview.textContent).toContain('Tidal power - Encyclopedia');
    expect(preview.textContent).toContain('encyclopedia.example.org');
    expect(citation.getAttribute('aria-describedby')).toBeTruthy();
    expect(document.getElementById(citation.getAttribute('aria-describedby') ?? '')?.textContent).toBe(
      'encyclopedia.example.org',
    );

    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByRole('tooltip')).toBeNull();

    fireEvent.blur(citation);
    fireEvent.mouseEnter(citation);
    const hovered = screen.getByRole('tooltip');
    // Moving the pointer onto the preview keeps it open (WCAG 1.4.13).
    fireEvent.mouseLeave(citation, { relatedTarget: hovered });
    fireEvent.mouseEnter(hovered);
    expect(screen.getByRole('tooltip')).toBe(hovered);

    fireEvent.mouseLeave(hovered, { relatedTarget: document.body });
    expect(screen.queryByRole('tooltip')).toBeNull();
  });

  it('lists each Source with a link to its page in a new tab and back to its Citation', async () => {
    const { report } = await showRun(doneRun());

    const sources = screen.getByRole('region', { name: 'Sources' });
    const page = within(sources).getByRole('link', {
      name: 'Tidal power output (opens in new tab)',
    });
    expect(page.getAttribute('href')).toBe('https://www.energy.example.org/tidal');
    expect(page.getAttribute('target')).toBe('_blank');
    expect(page.getAttribute('rel')).toContain('noopener');
    expect(within(sources).getAllByRole('listitem')[0]?.textContent).toContain('energy.example.org');

    const back = within(sources).getByRole('link', { name: 'Back to citation for Source 1' });
    const cited = document.getElementById(back.getAttribute('href')?.slice(1) ?? '');
    expect(cited).toBe(within(report).getAllByRole('link', { name: /^Source 1:/ })[0]);
  });

  it('shows no back link for a Source the Report does not cite', async () => {
    await showRun(doneRun('Bez cytatów [1].'));

    const sources = screen.getByRole('region', { name: 'Sources' });
    expect(within(sources).queryByRole('link', { name: 'Back to citation for Source 2' })).toBeNull();
    expect(within(sources).getByRole('link', { name: 'Back to citation for Source 1' })).toBeTruthy();
  });

  it('holds one quiet line while the Report is written, then shows the whole Report at once', async () => {
    const writing: Run = {
      schemaVersion: RUN_SCHEMA_VERSION,
      agent: TEST_AGENT,
      id: 'r1',
      question: QUESTION,
      createdAt: 0,
      status: 'writing',
      language: 'pl',
      writingStartedAt: 3,
      steps,
    };
    const { storage, report } = await showRun(writing);

    // The region keeps its heading and language, and is busy.
    expect(report.getAttribute('aria-busy')).toBe('true');
    expect(report.getAttribute('lang')).toBe('pl');
    expect(within(report).getByRole('heading', { level: 2 }).textContent).toBe('Report');
    const line = within(report).getByText('Writing report from 2 sources…');
    expect(line.getAttribute('lang')).toBe('en');
    expect(report.querySelectorAll('p')).toHaveLength(1);
    expect(screen.queryByRole('region', { name: 'Sources' })).toBeNull();

    await act(async () => {
      await storage.set({ [runKey('r1')]: doneRun('La Rance produkuje 500 GWh [1].') });
    });

    const done = screen.getByRole('region', { name: 'Report' });
    expect(done.getAttribute('aria-busy')).toBe('false');
    expect(within(done).queryByText(/Writing report/)).toBeNull();
    expect(within(done).getByRole('link', { name: 'Source 1: Tidal power output' })).toBeTruthy();
  });
});

describe('Report: full report link', () => {
  it('links a finished Run to the full-report page in a new tab', async () => {
    await showRun(doneRun());

    const link = screen.getByRole('link', { name: 'Open full report (opens in new tab)' });
    expect(link.getAttribute('href')).toBe('../report/index.html?run=r1');
    expect(link.getAttribute('target')).toBe('_blank');
  });
});
