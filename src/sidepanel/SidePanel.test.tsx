import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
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
    expect(
      within(steps)
        .getAllByRole('listitem')
        .map((item) => item.textContent),
    ).toEqual(['Searching: tidal power output', `Reading: ${PAGE_URL}`]);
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
    expect(
      within(steps)
        .getAllByRole('listitem')
        .map((item) => item.textContent),
    ).toEqual([
      'Searching: tidal power output',
      'Reading: Tidal power - Encyclopedia',
      'Finished researching',
    ]);
    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'Start' })).toHaveProperty('disabled', false),
    );
  });
});
