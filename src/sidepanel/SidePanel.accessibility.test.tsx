import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import axe from 'axe-core';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  RUN_INDEX_KEY,
  RUN_SCHEMA_VERSION,
  runKey,
  type Run,
  type RunOf,
  type Step,
} from '../shared/run';
import { installFakeChrome } from '../test/fakeChrome';
import { QUESTION_DRAFT_KEY } from './questionDraft';
import { SidePanel } from './SidePanel';
import { ANNOUNCE_INTERVAL_MS } from './StatusAnnouncer';
import { TEST_AGENT } from '../test/testAgent';

// Seam 2: what a screen-reader or keyboard user gets from the panel (ADR 0011).

const QUESTION = 'How much energy do tidal power plants produce?';

const searchStep: Step = {
  status: 'done',
  action: { name: 'search', query: 'tidal power output', notes: '' },
  startedAt: 0,
  finishedAt: 1,
  result: { type: 'search', results: [] },
};

function readStep(n: number): Step {
  return {
    status: 'done',
    action: { name: 'open_page', url: `https://example.org/tidal-${n}`, notes: `Note ${n}.` },
    startedAt: n,
    finishedAt: n,
    result: { type: 'page', title: `Tidal page ${n}`, text: 'Text.' },
  };
}

const finishStep: Step = {
  status: 'done',
  action: { name: 'finish', language: 'en', notes: '' },
  startedAt: 9,
  finishedAt: 9,
  result: { type: 'finish' },
};

function running(steps: Step[], id = 'r1'): Run {
  return { schemaVersion: RUN_SCHEMA_VERSION, agent: TEST_AGENT, id, question: QUESTION, createdAt: 0, status: 'running', steps };
}

function done(steps: Step[], id = 'r1'): RunOf<'done'> {
  return {
    schemaVersion: RUN_SCHEMA_VERSION,
    agent: TEST_AGENT,
    id,
    question: QUESTION,
    createdAt: 0,
    status: 'done',
    language: 'en',
    report: 'La Rance produces about 500 GWh a year [1].',
    steps,
  };
}

function writing(steps: Step[]): RunOf<'writing'> {
  const { report: _, ...rest } = done(steps);
  return { ...rest, status: 'writing', writingStartedAt: 9 };
}

type Storage = ReturnType<typeof installFakeChrome>['storage'];

async function save(storage: Storage, run: Run, index = [run.id]) {
  await act(() => storage.set({ [runKey(run.id)]: run, [RUN_INDEX_KEY]: index }));
}

const status = () => screen.getByRole('status');

// The panel is ready once the Run is shown and the status region knows which
// Run was latest when it opened.
async function openPanel() {
  render(<SidePanel />);
  await act(async () => {});
}

afterEach(() => {
  vi.useRealTimers();
});

describe('Status region', () => {
  it('announces phase changes, at most once every few seconds, and the Report once when ready', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true, toFake: ['setTimeout', 'clearTimeout', 'Date'] });
    const { storage } = installFakeChrome();
    await save(storage, running([searchStep]));
    await openPanel();
    await screen.findByRole('log', { name: 'Steps' });

    // Where the Run already was when the panel opened is not news.
    expect(status().textContent).toBe('');

    await save(storage, running([searchStep, readStep(1)]));
    expect(status().textContent).toBe('Reading page 1 of 8');

    // Too soon after the last announcement: held back, and replaced by newer phases.
    await save(storage, running([searchStep, readStep(1), readStep(2)]));
    await save(storage, running([searchStep, readStep(1), readStep(2), readStep(3)]));
    expect(status().textContent).toBe('Reading page 1 of 8');
    await act(() => vi.advanceTimersByTime(ANNOUNCE_INTERVAL_MS));
    expect(status().textContent).toBe('Reading page 3 of 8');

    const steps = [searchStep, readStep(1), readStep(2), readStep(3), finishStep];
    await save(storage, writing(steps));
    await act(() => vi.advanceTimersByTime(ANNOUNCE_INTERVAL_MS));
    expect(status().textContent).toBe('Writing report');

    // The Report is announced once, when it is ready, and not again.
    await act(() => vi.advanceTimersByTime(ANNOUNCE_INTERVAL_MS));
    await save(storage, done(steps));
    expect(status().textContent).toBe('Report ready, 3 sources');
    const announcements: string[] = [];
    const observer = new MutationObserver(() => announcements.push(status().textContent ?? ''));
    observer.observe(status(), { childList: true, characterData: true, subtree: true });
    await save(storage, { ...done(steps) });
    await act(() => vi.advanceTimersByTime(ANNOUNCE_INTERVAL_MS));
    observer.disconnect();
    expect(announcements).toEqual([]);
  });

  it('announces a Run started after the panel opened from its first phase', async () => {
    const { storage } = installFakeChrome();
    await save(storage, done([readStep(1), finishStep], 'old'));
    await openPanel();
    await screen.findByRole('region', { name: 'Report' });
    expect(status().textContent).toBe('');

    await save(storage, running([], 'new'), ['old', 'new']);
    await waitFor(() => expect(status().textContent).toBe('Searching'));
  });

  it('does not announce a finished Run reopened when the panel opens', async () => {
    const { storage } = installFakeChrome();
    await save(storage, done([readStep(1), finishStep]));
    await openPanel();
    await screen.findByRole('region', { name: 'Report' });
    await act(async () => {});
    expect(status().textContent).toBe('');
  });

  it('leaves a failure to the alert and drops a phase held back before it', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true, toFake: ['setTimeout', 'clearTimeout', 'Date'] });
    const { storage } = installFakeChrome();
    await save(storage, running([]));
    await openPanel();
    await save(storage, running([searchStep, readStep(1)]));
    expect(status().textContent).toBe('Reading page 1 of 8');

    await save(storage, running([searchStep, readStep(1), readStep(2)]));
    await save(storage, {
      ...running([searchStep, readStep(1), readStep(2)]),
      status: 'failed',
      stoppedIn: { phase: 'running' },
      error: { code: 'connection_error', retryable: true },
    });
    await act(() => vi.advanceTimersByTime(ANNOUNCE_INTERVAL_MS));
    expect(status().textContent).toBe('Reading page 1 of 8');
    expect(screen.getByRole('alert').textContent).not.toBe('');
  });
});

describe('Go to report', () => {
  it('never moves focus by itself, and takes the user to the Report when asked', async () => {
    const { storage, session } = installFakeChrome();
    await save(storage, running([searchStep]));
    await session.set({ [QUESTION_DRAFT_KEY]: 'Another question' });
    await openPanel();
    const question = await screen.findByRole('textbox', { name: 'Research question' });
    question.focus();

    await save(storage, done([readStep(1), finishStep]));
    const report = await screen.findByRole('region', { name: 'Report' });
    expect(document.activeElement).toBe(question);

    fireEvent.click(screen.getByRole('button', { name: 'Go to report' }));
    expect(document.activeElement).toBe(report);
  });
});

describe('Question field', () => {
  function type(question: string) {
    fireEvent.change(screen.getByRole('textbox', { name: 'Research question' }), {
      target: { value: question },
    });
  }

  it.each([
    ['Ctrl+Enter', { ctrlKey: true }],
    ['Cmd+Enter', { metaKey: true }],
  ])('starts a Run with %s, and Enter alone does not', async (_name, modifier) => {
    const { sentMessages } = installFakeChrome();
    await openPanel();
    type(QUESTION);
    const field = screen.getByRole('textbox', { name: 'Research question' });

    fireEvent.keyDown(field, { key: 'Enter' });
    expect(sentMessages).toEqual([]);

    fireEvent.keyDown(field, { key: 'Enter', ...modifier });
    expect(sentMessages).toEqual([{ type: 'start', question: QUESTION }]);
  });

  it('keeps a half-typed question when the panel is closed and reopened', async () => {
    const { session } = installFakeChrome();
    const { unmount } = render(<SidePanel />);
    type('How much energy do tidal');
    await waitFor(async () =>
      expect((await session.get(QUESTION_DRAFT_KEY))[QUESTION_DRAFT_KEY]).toBe('How much energy do tidal'),
    );
    unmount();

    render(<SidePanel />);
    await waitFor(() =>
      expect(screen.getByRole('textbox', { name: 'Research question' })).toHaveProperty(
        'value',
        'How much energy do tidal',
      ),
    );
  });
});

describe('axe', () => {
  async function expectNoViolations(element: Element) {
    const results = await axe.run(element, {
      // jsdom has no layout or paint, so colour contrast can't be measured.
      rules: { 'color-contrast': { enabled: false }, region: { enabled: false } },
    });
    expect(results.violations.map((v) => `${v.id}: ${v.nodes[0]?.html}`)).toEqual([]);
  }

  it('passes on the Step list, with a failed Step and Notes', async () => {
    const { storage } = installFakeChrome();
    const failed: Step = {
      status: 'failed',
      action: { name: 'open_page', url: 'https://example.org/blocked', notes: 'Blocked page.' },
      startedAt: 3,
      finishedAt: 4,
      failure: { code: 'page_blocked' },
    };
    await save(storage, running([searchStep, readStep(1), failed, readStep(2)]));
    await openPanel();
    await expectNoViolations(await screen.findByRole('log', { name: 'Steps' }));
  });

  it('passes on the Report and its Sources, while writing and when done', async () => {
    const { storage } = installFakeChrome();
    const steps = [readStep(1), readStep(2), finishStep];
    await save(storage, writing(steps));
    const { container } = render(<SidePanel />);
    await screen.findByRole('region', { name: 'Report' });
    await expectNoViolations(container);

    await save(storage, done(steps));
    await screen.findByRole('button', { name: 'Go to report' });
    await expectNoViolations(container);
  });
  it('passes on the History view, with the current Run among past ones', async () => {
    const { storage } = installFakeChrome();
    await save(storage, done([readStep(1), finishStep]));
    const { container } = render(<SidePanel />);
    fireEvent.click(screen.getByRole('button', { name: 'History' }));
    await screen.findByRole('list', { name: 'Past Runs' });
    await expectNoViolations(container);
  });
});
