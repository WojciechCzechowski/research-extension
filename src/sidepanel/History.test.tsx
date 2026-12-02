import { act, render, screen, waitFor, within, fireEvent } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { RUN_INDEX_KEY, RUN_SCHEMA_VERSION, runKey, type Run } from '../shared/run';
import { installFakeChrome } from '../test/fakeChrome';
import { SidePanel } from './SidePanel';
import { TEST_AGENT } from '../test/testAgent';

const base = { schemaVersion: RUN_SCHEMA_VERSION, agent: TEST_AGENT, createdAt: Date.UTC(2026, 0, 5, 12), steps: [] };
const older: Run = {
  ...base,
  id: 'old',
  question: 'Older question',
  status: 'done',
  language: 'en',
  report: 'The old report text.',
  steps: [
    {
      status: 'done',
      action: { name: 'search', query: 'old query', notes: '' },
      startedAt: 0,
      finishedAt: 1,
      result: { type: 'search', results: [] },
    },
  ],
};
const newer: Run = { ...base, id: 'new', question: 'Newer question', status: 'cancelled' };

async function seed() {
  const fake = installFakeChrome();
  const { storage } = fake;
  await storage.set({
    [RUN_INDEX_KEY]: ['old', 'broken', 'new'],
    [runKey('old')]: older,
    [runKey('broken')]: { ...older, id: 'broken', schemaVersion: 99 },
    [runKey('new')]: newer,
  });
  return fake;
}

describe('History', () => {
  it('lists past Runs newest first with status and date, and a damaged entry', async () => {
    await seed();
    render(<SidePanel />);
    fireEvent.click(screen.getByRole('button', { name: 'History' }));

    const list = await screen.findByRole('list', { name: 'Past Runs' });
    const items = within(list).getAllByRole('listitem');
    expect(items).toHaveLength(3);
    expect(items[0]?.textContent).toContain('Newer question');
    expect(items[0]?.textContent).toContain('Cancelled');
    expect(items[0]?.querySelector('time')?.getAttribute('datetime')).toBe('2026-01-05T12:00:00.000Z');
    expect(items[1]?.textContent).toBe("This run can't be displayed");
    expect(items[2]?.textContent).toContain('Older question');
    expect(items[2]?.textContent).toContain('Done');
  });

  it('reopens a past Run with its Steps and Report, and goes back', async () => {
    await seed();
    render(<SidePanel />);
    fireEvent.click(screen.getByRole('button', { name: 'History' }));

    fireEvent.click(await screen.findByRole('button', { name: 'Older question' }));

    // The research view comes back with the reopened Run, and focus on its question.
    await waitFor(() => expect(screen.getByText('Searching: old query')).toBeTruthy());
    await waitFor(() =>
      expect(document.activeElement).toBe(screen.getByRole('heading', { name: 'Older question' })),
    );
    expect(screen.getByText(/The old report text/)).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Back to the latest Run' }));
    await waitFor(() => expect(screen.queryByText('Searching: old query')).toBeNull());
  });

  it('keeps a Run reopened before the panel has read which Run is the latest', async () => {
    const { storage } = await seed();
    // The panel's first read of the Run index (when it opens) lands only after
    // the user has already reopened a Run from History.
    let release!: () => void;
    const released = new Promise<void>((resolve) => (release = resolve));
    const get = storage.get.bind(storage);
    let holding = true;
    storage.get = async (keys) => {
      if (keys === RUN_INDEX_KEY && holding) await released;
      return get(keys);
    };
    render(<SidePanel />);
    holding = false;
    fireEvent.click(screen.getByRole('button', { name: 'History' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Older question' }));
    await screen.findByText('Searching: old query');

    // Let the delayed read land and the panel settle on it.
    await act(async () => {
      release();
      await released;
      await new Promise((resolve) => setTimeout(resolve, 0));
    });

    expect(screen.getByText('Searching: old query')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Back to the latest Run' })).toBeTruthy();
  });

  it('is its own view: it replaces the research view, takes focus, and Back returns focus to the History button', async () => {
    await seed();
    render(<SidePanel />);
    const historyButton = screen.getByRole('button', { name: 'History' });

    fireEvent.click(historyButton);

    expect(document.activeElement).toBe(screen.getByRole('heading', { name: 'History' }));
    expect(screen.queryByRole('textbox', { name: 'Research question' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Settings' })).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Back' }));

    expect(screen.getByRole('textbox', { name: 'Research question' })).toBeTruthy();
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'History' }));
  });
});
