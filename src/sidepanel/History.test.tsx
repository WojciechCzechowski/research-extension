import { render, screen, waitFor, within, fireEvent } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { RUN_INDEX_KEY, RUN_SCHEMA_VERSION, runKey, type Run } from '../shared/run';
import { installFakeChrome } from '../test/fakeChrome';
import { SidePanel } from './SidePanel';

const base = { schemaVersion: RUN_SCHEMA_VERSION, createdAt: Date.UTC(2026, 0, 5, 12), steps: [] };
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
  const { storage } = installFakeChrome();
  await storage.set({
    [RUN_INDEX_KEY]: ['old', 'broken', 'new'],
    [runKey('old')]: older,
    [runKey('broken')]: { ...older, id: 'broken', schemaVersion: 99 },
    [runKey('new')]: newer,
  });
}

describe('History', () => {
  it('lists past Runs newest first with status and date, and a damaged entry', async () => {
    await seed();
    render(<SidePanel />);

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

    fireEvent.click(await screen.findByRole('button', { name: 'Older question' }));

    await waitFor(() => expect(screen.getByText('Searching: old query')).toBeTruthy());
    expect(screen.getByText(/The old report text/)).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Back to the latest Run' }));
    await waitFor(() => expect(screen.queryByText('Searching: old query')).toBeNull());
  });
});
