import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createRunEngine } from '../background/engine';
import { handleCommand } from '../background/handleCommand';
import { createStorageStore, type StorageArea } from '../background/store';
import { parseCommand } from '../shared/commands';
import { RUN_INDEX_KEY, RUN_SCHEMA_VERSION, runKey, type Run, type Step } from '../shared/run';
import { installFakeChrome } from '../test/fakeChrome';
import { fakeWeb, onlineNetwork, scriptedAgent, testClock } from '../test/fakes';
import { SidePanel } from './SidePanel';

const QUESTION = 'How much energy do tidal power plants produce?';
const PAGE_URL = 'https://example.org/tidal-power';

function askQuestion(question: string) {
  fireEvent.change(screen.getByRole('textbox', { name: 'Research question' }), {
    target: { value: question },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Start' }));
}

async function storeRun(storage: StorageArea, run: Run) {
  await storage.set({ [runKey(run.id)]: run, [RUN_INDEX_KEY]: [run.id] });
}

// The first line of each Step: what it did, without its Note or failure.
function stepLabels(steps: HTMLElement) {
  return within(steps)
    .getAllByRole('listitem')
    .map((item) => item.firstElementChild?.textContent);
}

function runningRun(steps: Step[], createdAt = 0): Run {
  return {
    schemaVersion: RUN_SCHEMA_VERSION,
    id: 'r1',
    question: QUESTION,
    createdAt,
    status: 'running',
    steps,
  };
}

const searchStep: Step = {
  status: 'done',
  action: { name: 'search', query: 'tidal power output', notes: '' },
  startedAt: 0,
  finishedAt: 1,
  result: { type: 'search', results: [] },
};

describe('SidePanel', () => {
  it('sends a start command with the question', () => {
    const { sentMessages } = installFakeChrome();
    render(<SidePanel />);

    askQuestion(`  ${QUESTION} `);

    expect(sentMessages).toEqual([{ type: 'start', question: QUESTION }]);
  });

  it('does not start without a question', () => {
    installFakeChrome();
    render(<SidePanel />);

    expect(screen.getByRole('button', { name: 'Start' })).toHaveProperty('disabled', true);
  });

  it('shows the Steps of an active Run and does not allow starting another', async () => {
    const { storage } = installFakeChrome();
    await storeRun(storage, {
      schemaVersion: RUN_SCHEMA_VERSION,
      id: 'r1',
      question: QUESTION,
      createdAt: 0,
      status: 'running',
      steps: [
        searchStep,
        {
          status: 'pending',
          action: { name: 'open_page', url: PAGE_URL, notes: '' },
          startedAt: 2,
        },
      ],
    });

    render(<SidePanel />);

    const steps = await screen.findByRole('list', { name: 'Steps' });
    expect(stepLabels(steps)).toEqual(['Searching: tidal power output', `Reading: ${PAGE_URL}`]);
    fireEvent.change(screen.getByRole('textbox', { name: 'Research question' }), {
      target: { value: 'Another question' },
    });
    expect(screen.getByRole('button', { name: 'Start' })).toHaveProperty('disabled', true);
  });

  it('runs a question end to end and shows the Steps and the Report', async () => {
    const { storage, sentMessages } = installFakeChrome();
    const { agent } = scriptedAgent(
      [
        { name: 'search', query: 'tidal power output', notes: '' },
        {
          name: 'open_page',
          url: PAGE_URL,
          notes: 'The encyclopedia entry looks relevant.',
        },
        {
          name: 'finish',
          language: 'en',
          notes: 'La Rance produces about 500 GWh a year.',
        },
      ],
      ['Tidal plants produce ', 'modest amounts of energy.'],
    );
    const engine = createRunEngine({
      agent,
      web: fakeWeb(
        {
          'tidal power output': [{ title: 'Tidal power', url: PAGE_URL, snippet: '' }],
        },
        {
          [PAGE_URL]: {
            title: 'Tidal power - Encyclopedia',
            text: 'La Rance produces about 500 GWh a year.',
          },
        },
      ),
      store: createStorageStore(storage),
      clock: testClock(),
      network: onlineNetwork,
    });
    render(<SidePanel />);

    askQuestion(QUESTION);
    const command = parseCommand(sentMessages[0]);
    if (!command) throw new Error('expected a command');
    await handleCommand(command, engine);

    const report = await screen.findByRole('region', { name: 'Report' });
    expect(report.textContent).toContain('Tidal plants produce modest amounts of energy.');
    const steps = screen.getByRole('list', { name: 'Steps' });
    expect(stepLabels(steps)).toEqual([
      'Searching: tidal power output',
      'Reading: Tidal power - Encyclopedia',
      'Finished researching',
    ]);
    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'Start' })).toHaveProperty('disabled', false),
    );
  });

  describe('Notes, failed Steps and progress', () => {
    afterEach(() => vi.useRealTimers());

    const blockedStep: Step = {
      status: 'failed',
      action: {
        name: 'open_page',
        url: PAGE_URL,
        notes: 'Found a promising page.',
      },
      startedAt: 2,
      finishedAt: 3,
      failure: { code: 'page_blocked' },
    };

    it("shows each finished Step's Note, which is what the Agent chose to keep from its result", async () => {
      const { storage } = installFakeChrome();
      await storeRun(
        storage,
        runningRun([
          searchStep,
          {
            status: 'done',
            action: {
              name: 'open_page',
              url: PAGE_URL,
              notes: 'Two results; the first looks best.',
            },
            startedAt: 2,
            finishedAt: 3,
            result: {
              type: 'page',
              title: 'Tidal power',
              text: 'La Rance makes 500 GWh.',
            },
          },
          {
            status: 'pending',
            action: {
              name: 'search',
              query: 'more',
              notes: 'La Rance makes 500 GWh a year.',
            },
            startedAt: 4,
          },
        ]),
      );

      render(<SidePanel />);

      const items = within(await screen.findByRole('list', { name: 'Steps' })).getAllByRole(
        'listitem',
      );
      expect(items[0]?.textContent).toContain('Two results; the first looks best.');
      expect(items[1]?.textContent).toContain('La Rance makes 500 GWh a year.');
      // Nothing has been learned from the pending Step yet.
      expect(items[2]?.textContent).not.toContain('Note');
    });

    it('shows a failed Step with an icon and a plain-language reason, and the Run carries on', async () => {
      const { storage } = installFakeChrome();
      await storeRun(storage, runningRun([searchStep, blockedStep]));

      render(<SidePanel />);

      const steps = await screen.findByRole('list', { name: 'Steps' });
      const failed = within(steps).getAllByRole('listitem')[1];
      expect(failed?.textContent).toContain('✕ Blocked: the site refused access');
      expect(failed?.textContent).toContain(PAGE_URL);
    });

    it('shows progress against the step and page limits', async () => {
      const { storage } = installFakeChrome();
      await storeRun(storage, runningRun([searchStep, blockedStep]));

      render(<SidePanel />);

      expect(await screen.findByText('Step 2 of 20 · Page 1 of 8')).toBeTruthy();
    });

    it('says so when a Step takes longer than about 20 seconds, and not before', async () => {
      vi.useFakeTimers({ shouldAdvanceTime: true });
      vi.setSystemTime(10_000);
      const { storage } = installFakeChrome();
      const pendingStep: Step = {
        status: 'pending',
        action: { name: 'open_page', url: PAGE_URL, notes: '' },
        startedAt: 10_000,
      };
      await storeRun(storage, runningRun([searchStep, pendingStep], 10_000));
      const message = /Taking longer than usual\. You can wait or write the report now/;

      render(<SidePanel />);
      await screen.findByRole('list', { name: 'Steps' });
      expect(screen.queryByText(message)).toBeNull();

      await act(async () => {
        await vi.advanceTimersByTimeAsync(20_000);
      });

      expect(screen.getByText(message)).toBeTruthy();
    });
  });

  describe('stopping a Run', () => {
    it('explains why Start is disabled while a Run is active', async () => {
      const { storage } = installFakeChrome();
      await storeRun(storage, runningRun([searchStep]));

      render(<SidePanel />);

      const start = await screen.findByRole('button', { name: 'Start' });
      expect(start).toHaveProperty('disabled', true);
      const reason = screen.getByText(/A Run is already in progress/);
      expect(start.getAttribute('aria-describedby')).toBe(reason.id);
    });

    it('gives no reason once the Run is over', async () => {
      const { storage } = installFakeChrome();
      await storeRun(storage, {
        ...runningRun([searchStep]),
        status: 'cancelled',
      });

      render(<SidePanel />);

      await screen.findByText('Cancelled');
      expect(screen.queryByText(/already in progress/)).toBeNull();
    });

    it('sends writeNow when "Write report now" is chosen during research', async () => {
      const { storage, sentMessages } = installFakeChrome();
      await storeRun(storage, runningRun([searchStep]));
      render(<SidePanel />);

      fireEvent.click(await screen.findByRole('button', { name: 'Write report now' }));

      expect(sentMessages).toEqual([{ type: 'writeNow' }]);
    });

    it('offers "Write report now" only while researching', async () => {
      const { storage } = installFakeChrome();
      await storeRun(storage, {
        ...runningRun([searchStep]),
        status: 'writing',
        language: 'en',
        report: 'Partly',
      });
      render(<SidePanel />);

      await screen.findByText('Writing report…');
      expect(screen.queryByRole('button', { name: 'Write report now' })).toBeNull();
    });

    it('asks for confirmation before cancelling, and only then sends cancel', async () => {
      const { storage, sentMessages } = installFakeChrome();
      await storeRun(storage, runningRun([searchStep]));
      render(<SidePanel />);

      fireEvent.click(await screen.findByRole('button', { name: 'Cancel run' }));

      expect(sentMessages).toEqual([]);
      const dialog = screen.getByRole('dialog', { name: 'Cancel this run?' });
      expect(dialog.textContent).toContain('discard');
      fireEvent.click(within(dialog).getByRole('button', { name: 'Discard and cancel' }));
      expect(sentMessages).toEqual([{ type: 'cancel' }]);
    });

    it('keeps the Run when the confirmation is dismissed', async () => {
      const { storage, sentMessages } = installFakeChrome();
      await storeRun(storage, runningRun([searchStep]));
      render(<SidePanel />);

      fireEvent.click(await screen.findByRole('button', { name: 'Cancel run' }));
      const dialog = screen.getByRole('dialog', { name: 'Cancel this run?' });
      fireEvent.click(within(dialog).getByRole('button', { name: 'Keep researching' }));

      expect(sentMessages).toEqual([]);
      expect(screen.queryByRole('dialog')).toBeNull();
    });

    it('says when the Report stopped at a limit', async () => {
      const { storage } = installFakeChrome();
      await storeRun(storage, {
        ...runningRun([searchStep]),
        status: 'done',
        language: 'en',
        report: 'Findings.',
        stoppedAtLimit: 'pages',
      });

      render(<SidePanel />);

      expect(await screen.findByText(/Stopped at the page limit/)).toBeTruthy();
    });
  });
});
