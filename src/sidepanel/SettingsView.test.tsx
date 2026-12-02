import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import axe from 'axe-core';
import { describe, expect, it } from 'vitest';
import { KEY_PROBLEM_KEY } from '../shared/apiKey';
import { RUN_INDEX_KEY, RUN_SCHEMA_VERSION, runKey, type Run, type Step } from '../shared/run';
import { MOCK_SCENARIO_KEY, MODE_KEY, MODEL_KEY } from '../shared/settings';
import { installFakeChrome } from '../test/fakeChrome';
import { SidePanel } from './SidePanel';
import { TEST_AGENT } from '../test/testAgent';

// Seam 2: Settings as their own view in the side panel (ticket 21).

const QUESTION = 'How much energy do tidal power plants produce?';

function step(n: number): Step {
  return {
    status: 'done',
    action: { name: 'search', query: `tidal ${n}`, notes: '' },
    startedAt: n,
    finishedAt: n,
    result: { type: 'search', results: [] },
  };
}

function running(steps: Step[]): Run {
  return { schemaVersion: RUN_SCHEMA_VERSION, agent: TEST_AGENT, id: 'r1', question: QUESTION, createdAt: Date.now(), status: 'running', steps };
}

function readStep(n: number): Step {
  return {
    status: 'done',
    action: { name: 'open_page', url: `https://example.org/tidal-${n}`, notes: '' },
    startedAt: n,
    finishedAt: n,
    result: { type: 'page', title: `Tidal page ${n}`, text: 'Text.' },
  };
}

// The Settings view, apart from the panel-level alert for a Run failing meanwhile.
const settingsRegion = () => screen.getByRole('region', { name: 'Settings' });

const gear = () => screen.getByRole('button', { name: 'Settings' });
const settingsHeading = () => screen.getByRole('heading', { name: 'Settings' });

describe('Settings view', () => {
  it('replaces the research view when opened from the gear button, and Back returns to it', async () => {
    const { storage } = installFakeChrome();
    await storage.set({ [runKey('r1')]: running([step(1)]), [RUN_INDEX_KEY]: ['r1'] });
    render(<SidePanel />);
    await screen.findByRole('log', { name: 'Steps' });

    fireEvent.click(gear());

    expect(screen.getByRole('region', { name: 'Settings' })).toBeTruthy();
    expect(screen.queryByRole('textbox', { name: 'Research question' })).toBeNull();
    expect(screen.queryByRole('log', { name: 'Steps' })).toBeNull();
    expect(screen.queryByRole('heading', { name: QUESTION })).toBeNull();
    expect(screen.queryByRole('region', { name: 'History' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Settings' })).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Back' }));

    expect(screen.queryByRole('region', { name: 'Settings' })).toBeNull();
    expect(screen.getByRole('textbox', { name: 'Research question' })).toBeTruthy();
    expect(screen.getByRole('log', { name: 'Steps' })).toBeTruthy();
  });

  it('moves focus to the Settings heading when opened and back to the gear button when closed', () => {
    installFakeChrome();
    render(<SidePanel />);

    fireEvent.click(gear());
    expect(document.activeElement).toBe(settingsHeading());

    fireEvent.click(screen.getByRole('button', { name: 'Back' }));
    expect(document.activeElement).toBe(gear());
  });

  it('does not move focus when the panel opens', () => {
    installFakeChrome();
    render(<SidePanel />);
    expect(document.activeElement).toBe(document.body);
  });

  it('lets a Run keep going while Settings is open, and shows where it got to on return', async () => {
    const { storage } = installFakeChrome();
    await storage.set({ [runKey('r1')]: running([step(1)]), [RUN_INDEX_KEY]: ['r1'] });
    render(<SidePanel />);
    await screen.findByRole('log', { name: 'Steps' });
    fireEvent.click(gear());

    await act(() => storage.set({ [runKey('r1')]: running([step(1), readStep(2), readStep(3)]) }));
    // The status region keeps announcing progress while Settings is open.
    await waitFor(() => expect(screen.getByRole('status').textContent).toBe('Reading page 2 of 8'));

    fireEvent.click(screen.getByRole('button', { name: 'Back' }));
    const steps = screen.getByRole('log', { name: 'Steps' });
    expect(within(steps).getAllByRole('listitem')).toHaveLength(3);
    expect(screen.getByText('Researching…')).toBeTruthy();
  });

  it('alerts when the Run fails while Settings is open, but not about a failure from before', async () => {
    const { storage } = installFakeChrome();
    await storage.set({ [runKey('r1')]: running([step(1)]), [RUN_INDEX_KEY]: ['r1'] });
    render(<SidePanel />);
    await screen.findByRole('log', { name: 'Steps' });
    fireEvent.click(gear());
    const alert = screen.getByRole('alert');
    expect(alert.textContent).toBe('');

    await act(() =>
      storage.set({
        [runKey('r1')]: {
          ...running([step(1)]),
          status: 'failed',
          stoppedIn: { phase: 'running' },
          error: { code: 'auth_failed', retryable: false },
        },
      }),
    );
    expect(screen.getByRole('alert').textContent).toMatch(/API key was not accepted/);

    fireEvent.click(screen.getByRole('button', { name: 'Back' }));
    fireEvent.click(gear());
    expect(screen.getByRole('alert').textContent).toBe('');
  });

  it('keeps the question being typed while Settings is open', async () => {
    installFakeChrome();
    render(<SidePanel />);
    fireEvent.change(screen.getByRole('textbox', { name: 'Research question' }), {
      target: { value: 'How much energy' },
    });

    fireEvent.click(gear());
    fireEvent.click(screen.getByRole('button', { name: 'Back' }));

    await waitFor(() =>
      expect(screen.getByRole('textbox', { name: 'Research question' })).toHaveProperty('value', 'How much energy'),
    );
  });
});

describe('Next Run summary', () => {
  it('shows Mock mode and the Mock scenario', async () => {
    const { storage } = installFakeChrome();
    render(<SidePanel />);
    expect(screen.getByText('Next Run: Mock mode, Happy path scenario')).toBeTruthy();

    await act(() => storage.set({ [MOCK_SCENARIO_KEY]: 'rateLimited' }));
    expect(screen.getByText('Next Run: Mock mode, Rate limited scenario')).toBeTruthy();
  });

  it('shows own-key mode and the model', async () => {
    const { storage } = installFakeChrome();
    await storage.set({ [MODE_KEY]: 'ownKey', [MODEL_KEY]: 'claude-haiku-5-5' });
    render(<SidePanel />);
    expect(await screen.findByText('Next Run: Own key, Haiku 5.5')).toBeTruthy();
  });

  it('follows a change made in Settings', async () => {
    installFakeChrome();
    render(<SidePanel />);
    fireEvent.click(gear());
    fireEvent.click(screen.getByRole('radio', { name: 'Own key' }));
    await screen.findByLabelText('Anthropic API key');
    fireEvent.click(screen.getByRole('button', { name: 'Back' }));

    expect(await screen.findByText('Next Run: Own key, Opus 5.5')).toBeTruthy();
  });
});

describe('Invalid key', () => {
  it('tells the research view to open Settings, and explains it next to the key field there', async () => {
    const { storage } = installFakeChrome();
    await storage.set({ [MODE_KEY]: 'ownKey', [KEY_PROBLEM_KEY]: 'rejected' });
    render(<SidePanel />);

    expect(await screen.findByText(/did not accept your API key\. Open Settings to fix it/)).toBeTruthy();

    fireEvent.click(gear());
    const input = await screen.findByLabelText('Anthropic API key');
    const alert = await within(settingsRegion()).findByRole('alert');
    expect(alert.textContent).toMatch(/did not accept this key/);
    expect(input.getAttribute('aria-describedby')?.split(' ')).toContain(alert.id);
  });

  it('says nothing about the key in Mock mode', async () => {
    const { storage } = installFakeChrome();
    await storage.set({ [KEY_PROBLEM_KEY]: 'missing' });
    render(<SidePanel />);
    await screen.findByText(/Next Run: Mock mode/);
    await act(async () => {});
    expect(screen.queryByText(/Open Settings/)).toBeNull();
  });
});

describe('axe', () => {
  it('passes on the Settings view on its own', async () => {
    installFakeChrome();
    render(<SidePanel />);
    fireEvent.click(gear());
    const view = screen.getByRole('region', { name: 'Settings' });
    const results = await axe.run(view, {
      // jsdom has no layout or paint, so colour contrast can't be measured.
      rules: { 'color-contrast': { enabled: false }, region: { enabled: false } },
    });
    expect(results.violations.map((v) => `${v.id}: ${v.nodes[0]?.html}`)).toEqual([]);
  });

  it('passes on the panel header and the research view with the summary line', async () => {
    installFakeChrome();
    const { container } = render(<SidePanel />);
    const results = await axe.run(container, {
      rules: { 'color-contrast': { enabled: false }, region: { enabled: false } },
    });
    expect(results.violations.map((v) => `${v.id}: ${v.nodes[0]?.html}`)).toEqual([]);
  });
});
