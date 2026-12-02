import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { RUN_INDEX_KEY, RUN_SCHEMA_VERSION, runKey, type Run } from '../shared/run';
import { installFakeChrome } from '../test/fakeChrome';
import { SidePanel } from './SidePanel';
import { TEST_AGENT } from '../test/testAgent';

// Seam 2: when the Report can't be rendered, its section falls back to the
// plain text with a Copy button, and the rest of the panel still works.
// Rendering is made to fail by breaking the Report's markup parser.
vi.mock('./reportMarkup', () => ({
  parseReport: () => {
    throw new Error('Report markup failed');
  },
}));

const REPORT = 'La Rance produces about 500 GWh a year [1].\n\n## Impact';

const run: Run = {
  schemaVersion: RUN_SCHEMA_VERSION,
  agent: TEST_AGENT,
  id: 'r1',
  question: 'How much energy do tidal power plants produce?',
  createdAt: 0,
  status: 'done',
  language: 'en',
  report: REPORT,
  steps: [],
};

describe('Report fallback', () => {
  afterEach(() => vi.restoreAllMocks());

  it('shows the plain text with a Copy button when the Report cannot be rendered', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const { storage } = installFakeChrome();
    const writeText = vi.fn(async () => {});
    vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText } });
    await storage.set({ [runKey(run.id)]: run, [RUN_INDEX_KEY]: [run.id] });

    render(<SidePanel />);

    const report = await screen.findByRole('region', { name: 'Report' });
    expect(report.textContent).toContain('La Rance produces about 500 GWh a year [1].');
    expect(report.textContent).toContain('## Impact');
    await act(async () => {
      fireEvent.click(within(report).getByRole('button', { name: 'Copy' }));
    });
    expect(writeText).toHaveBeenCalledWith(REPORT);
    expect(within(report).getByRole('status').textContent).toBe('Copied');
    // The rest of the panel is unaffected.
    expect(screen.getByRole('heading', { name: run.question })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'New research' })).toBeTruthy();
  });
});
