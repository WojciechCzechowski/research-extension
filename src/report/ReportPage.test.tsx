import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { RUN_SCHEMA_VERSION, runKey, type Run, type Step } from '../shared/run';
import { installFakeChrome } from '../test/fakeChrome';
import { ReportPage } from './ReportPage';
import { TEST_AGENT } from '../test/testAgent';

// Seam 2: the full-report page renders a saved Run's Report, saves it as PDF
// through the print dialog and downloads it as Markdown.

const QUESTION = 'Ile energii produkują elektrownie pływowe?';

const steps: Step[] = [
  {
    status: 'done',
    action: { name: 'open_page', url: 'https://www.energy.example.org/tidal', notes: '' },
    startedAt: 0,
    finishedAt: 1,
    result: { type: 'page', title: 'Tidal power output', text: 'text' },
  },
];

const REPORT = ['# Wyniki', 'La Rance produkuje 500 GWh rocznie [1].', '### Szczegóły', '- Pierwsza [1]'].join(
  '\n\n',
);

function run(status: 'done' | 'writing' = 'done'): Run {
  const base = {
    schemaVersion: RUN_SCHEMA_VERSION,
    agent: TEST_AGENT,
    id: 'r1',
    question: QUESTION,
    createdAt: 0,
    language: 'pl',
    steps,
  };
  return status === 'done'
    ? { ...base, status, report: REPORT }
    : { ...base, status, writingStartedAt: 0 };
}

async function showPage(saved: Run | undefined, runId = 'r1') {
  const { storage } = installFakeChrome();
  if (saved) await storage.set({ [runKey(saved.id)]: saved });
  render(<ReportPage runId={runId} />);
  return { storage };
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('ReportPage', () => {
  it('renders the Run by id with the panel’s Report: language, headings, Citations and Sources', async () => {
    await showPage(run());

    const report = await screen.findByRole('region', { name: 'Report' });
    expect(report.getAttribute('lang')).toBe('pl');
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Claude Research');
    const levels = (level: number) =>
      screen.getAllByRole('heading', { level }).map((heading) => heading.textContent);
    expect(levels(2)).toEqual(['Report', 'Sources']);
    expect(levels(3)).toEqual(['Wyniki']);
    expect(levels(4)).toEqual(['Szczegóły']);
    expect(within(report).getAllByRole('link', { name: 'Source 1: Tidal power output' })).toHaveLength(2);
    expect(screen.getByRole('region', { name: 'Sources' })).toBeTruthy();
    expect(screen.getByText(QUESTION)).toBeTruthy();
    expect(document.title).toContain(QUESTION);
  });

  it('says so when the Run is missing or has no Report', async () => {
    await showPage(undefined, 'nope');
    expect((await screen.findByRole('status')).textContent).toContain('could not be found');
  });

  it('says so for a Run that has no Report, and offers no saving', async () => {
    await showPage({ ...run(), status: 'cancelled' } as Run);
    expect(await screen.findByText('This Run has no Report to show.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Save as PDF' })).toBeNull();
  });

  it('says the Report is being written, then shows it and offers saving once it is done', async () => {
    const { storage } = await showPage(run('writing'));
    expect((await screen.findByText('Writing report…')).getAttribute('role')).toBe('status');
    expect(screen.queryByRole('region', { name: 'Report' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Save as PDF' })).toBeNull();

    await act(async () => {
      await storage.set({ [runKey('r1')]: run('done') });
    });
    expect(screen.queryByText('Writing report…')).toBeNull();
    expect(screen.getByRole('region', { name: 'Report' }).textContent).toContain('La Rance');
    expect(screen.getByRole('button', { name: 'Save as PDF' })).toBeTruthy();
  });

  it('opens the print dialog for Save as PDF', async () => {
    const print = vi.fn();
    vi.stubGlobal('print', print);
    await showPage(run());

    fireEvent.click(await screen.findByRole('button', { name: 'Save as PDF' }));
    expect(print).toHaveBeenCalledOnce();
  });

  it('downloads the Report as a Markdown file', async () => {
    let blob: Blob | undefined;
    URL.createObjectURL = vi.fn((object: Blob | MediaSource) => {
      blob = object as Blob;
      return 'blob:report';
    });
    URL.revokeObjectURL = vi.fn();
    const click = vi
      .spyOn(HTMLAnchorElement.prototype, 'click')
      .mockImplementation(function (this: HTMLAnchorElement) {
        expect(this.download).toBe('ile-energii-produkuja-elektrownie-pływowe.md');
        expect(this.href).toBe('blob:report');
      });
    await showPage(run());

    fireEvent.click(await screen.findByRole('button', { name: 'Download Markdown' }));

    expect(click).toHaveBeenCalledOnce();
    const text = await blob?.text();
    expect(text).toContain(`# ${QUESTION}`);
    expect(text).toContain('## Wyniki');
    expect(text).toContain('La Rance produkuje 500 GWh rocznie [1].');
    expect(text).toContain('## Sources\n\n1. [Tidal power output](<https://www.energy.example.org/tidal>)');
  });
});
