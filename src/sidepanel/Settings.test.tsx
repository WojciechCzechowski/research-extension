import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import axe from 'axe-core';
import { describe, expect, it } from 'vitest';
import { API_KEY_KEY, KEY_PROBLEM_KEY, loadApiKey } from '../shared/apiKey';
import { RUN_INDEX_KEY, RUN_SCHEMA_VERSION, runKey, type Run } from '../shared/run';
import {
  DEFAULT_EXCLUDED_DOMAINS,
  EXCLUDED_DOMAINS_KEY,
  LIMITS_KEY,
  MODE_KEY,
  MODEL_KEY,
} from '../shared/settings';
import { installFakeChrome } from '../test/fakeChrome';
import { SidePanel } from './SidePanel';
import { TEST_AGENT } from '../test/testAgent';

// The text of the elements an element is described by (aria-describedby).
function description(element: HTMLElement): string {
  return (element.getAttribute('aria-describedby') ?? '')
    .split(' ')
    .map((id) => document.getElementById(id)?.textContent ?? '')
    .join(' ');
}

// The Settings view, apart from the panel-level alert for a Run failing meanwhile.
const settingsRegion = () => screen.getByRole('region', { name: 'Settings' });

const KEY = 'sk-ant-api03-abcdefghij';

// Settings are their own view, opened from the gear button in the panel header.
function renderSettings() {
  const result = render(<SidePanel />);
  fireEvent.click(screen.getByRole('button', { name: 'Settings' }));
  return result;
}

function chooseOwnKey() {
  fireEvent.click(screen.getByRole('radio', { name: 'Own key' }));
}

async function ownKeyMode() {
  const fake = installFakeChrome();
  await fake.storage.set({ [MODE_KEY]: 'ownKey' });
  renderSettings();
  await screen.findByLabelText('Anthropic API key');
  return fake;
}

describe('Settings: mode', () => {
  it('starts in Mock mode and switches to own-key mode and back', async () => {
    const { storage } = installFakeChrome();
    renderSettings();

    expect((screen.getByRole('radio', { name: 'Mock mode' }) as HTMLInputElement).checked).toBe(true);
    expect(screen.getByRole('combobox', { name: 'Mock scenario' })).toBeTruthy();

    chooseOwnKey();
    await waitFor(async () => expect((await storage.get(MODE_KEY))[MODE_KEY]).toBe('ownKey'));
    expect(await screen.findByLabelText('Anthropic API key')).toBeTruthy();

    fireEvent.click(screen.getByRole('radio', { name: 'Mock mode' }));
    expect(await screen.findByRole('combobox', { name: 'Mock scenario' })).toBeTruthy();
  });
});

describe('Settings: API key storage', () => {
  it('keeps the key in session storage by default, never in local or sync', async () => {
    const { storage, session } = await ownKeyMode();

    fireEvent.change(screen.getByLabelText('Anthropic API key'), { target: { value: KEY } });
    fireEvent.click(screen.getByRole('button', { name: 'Save key' }));

    await waitFor(async () => expect((await session.get(API_KEY_KEY))[API_KEY_KEY]).toBe(KEY));
    expect(await storage.get(API_KEY_KEY)).toEqual({});
    expect(await screen.findByText(/A key is saved/)).toBeTruthy();
    expect((screen.getByLabelText('Anthropic API key') as HTMLInputElement).value).toBe('');
  });

  it('keeps the key in local storage only when "Remember key on this device" is ticked', async () => {
    const { storage, session } = await ownKeyMode();

    fireEvent.click(screen.getByRole('checkbox', { name: 'Remember key on this device' }));
    fireEvent.change(screen.getByLabelText('Anthropic API key'), { target: { value: KEY } });
    fireEvent.click(screen.getByRole('button', { name: 'Save key' }));

    await waitFor(async () => expect((await storage.get(API_KEY_KEY))[API_KEY_KEY]).toBe(KEY));
    expect(await session.get(API_KEY_KEY)).toEqual({});
  });

  it('moves a saved key from local to session when it is saved again without remembering', async () => {
    const { storage, session } = await ownKeyMode();
    await storage.set({ [API_KEY_KEY]: KEY });
    const areas = { session, local: storage };
    expect(await loadApiKey(areas as never)).toBe(KEY);

    // The box shows the saved key is remembered once that has been read;
    // only then does a click untick it.
    const remember = await screen.findByRole('checkbox', { name: 'Remember key on this device' });
    await waitFor(() => expect(remember).toHaveProperty('checked', true));
    fireEvent.click(remember);
    fireEvent.change(screen.getByLabelText('Anthropic API key'), { target: { value: `${KEY}2` } });
    fireEvent.click(screen.getByRole('button', { name: 'Save key' }));

    // The key is written to session before it is removed from local, so wait
    // for both rather than checking local between the two writes.
    await waitFor(async () => {
      expect((await session.get(API_KEY_KEY))[API_KEY_KEY]).toBe(`${KEY}2`);
      expect(await storage.get(API_KEY_KEY)).toEqual({});
    });
  });

  it('removes the key from both areas', async () => {
    const { storage, session } = await ownKeyMode();
    await session.set({ [API_KEY_KEY]: KEY });

    fireEvent.click(await screen.findByRole('button', { name: 'Remove key' }));

    await waitFor(async () => {
      expect(await session.get(API_KEY_KEY)).toEqual({});
      expect(await storage.get(API_KEY_KEY)).toEqual({});
    });
  });

  it('links an error to a key that is not a key, and saves nothing', async () => {
    const { session } = await ownKeyMode();

    const input = screen.getByLabelText('Anthropic API key');
    fireEvent.change(input, { target: { value: 'hello' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save key' }));

    const alert = await within(settingsRegion()).findByRole('alert');
    expect(input.getAttribute('aria-invalid')).toBe('true');
    expect(input.getAttribute('aria-describedby')?.split(' ')).toContain(alert.id);
    expect(await session.get(API_KEY_KEY)).toEqual({});
  });

  it('says next to the key field when a Run found the key rejected, until a new key is saved', async () => {
    const { storage } = await ownKeyMode();
    await storage.set({ [KEY_PROBLEM_KEY]: 'rejected' });

    const input = screen.getByLabelText('Anthropic API key');
    const alert = await within(settingsRegion()).findByRole('alert');
    expect(alert.textContent).toMatch(/did not accept this key/);
    expect(alert.textContent).toMatch(/console\.anthropic\.com/);
    expect(input.getAttribute('aria-invalid')).toBe('true');
    expect(description(input)).toContain(alert.textContent ?? '');

    fireEvent.change(input, { target: { value: KEY } });
    fireEvent.click(screen.getByRole('button', { name: 'Save key' }));

    await waitFor(() => expect(within(settingsRegion()).queryByRole('alert')).toBeNull());
    expect(await storage.get(KEY_PROBLEM_KEY)).toEqual({});
  });

  it('says when a Run needed a key and none was saved', async () => {
    const { storage } = await ownKeyMode();
    await storage.set({ [KEY_PROBLEM_KEY]: 'missing' });

    expect((await within(settingsRegion()).findByRole('alert')).textContent).toMatch(/No API key is saved/);
  });

  it('does not show the key anywhere', async () => {
    const { session } = await ownKeyMode();
    await session.set({ [API_KEY_KEY]: KEY });
    await screen.findByRole('button', { name: 'Remove key' });
    expect(document.body.textContent).not.toContain(KEY);
  });
});

describe('Settings: model', () => {
  it('defaults to Opus 5.5, lets the user pick another, and says the cheaper ones save money', async () => {
    const { storage } = await ownKeyMode();

    const picker = screen.getByRole('combobox', { name: 'Model' });
    expect((picker as HTMLSelectElement).value).toBe('claude-opus-5-5');
    expect(within(picker).getAllByRole('option').map((o) => o.textContent)).toEqual([
      'Opus 5.5',
      'Sonnet 5.5',
      'Haiku 5.5',
    ]);
    expect(description(picker)).toMatch(/save money/);

    fireEvent.change(picker, { target: { value: 'claude-haiku-5-5' } });
    await waitFor(async () =>
      expect((await storage.get(MODEL_KEY))[MODEL_KEY]).toBe('claude-haiku-5-5'),
    );
  });
});

describe('Settings: limits', () => {
  it('shows the default limits and saves edited ones in the units the engine uses', async () => {
    const { storage } = installFakeChrome();
    renderSettings();

    expect((screen.getByLabelText('Step limit') as HTMLInputElement).value).toBe('20');
    expect((screen.getByLabelText('Page limit') as HTMLInputElement).value).toBe('8');
    expect((screen.getByLabelText('Time limit (minutes)') as HTMLInputElement).value).toBe('10');

    fireEvent.change(screen.getByLabelText('Step limit'), { target: { value: '5' } });
    fireEvent.change(screen.getByLabelText('Page limit'), { target: { value: '3' } });
    fireEvent.change(screen.getByLabelText('Time limit (minutes)'), { target: { value: '2' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save limits' }));

    await waitFor(async () =>
      expect((await storage.get(LIMITS_KEY))[LIMITS_KEY]).toEqual({
        maxSteps: 5,
        maxPages: 3,
        maxRunMs: 120_000,
      }),
    );
    expect(await screen.findByText(/Limits saved/)).toBeTruthy();
  });

  it('links an error to each invalid limit and saves nothing', async () => {
    const { storage } = installFakeChrome();
    renderSettings();

    const steps = screen.getByLabelText('Step limit');
    fireEvent.change(steps, { target: { value: '0' } });
    fireEvent.change(screen.getByLabelText('Page limit'), { target: { value: 'many' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save limits' }));

    expect(steps.getAttribute('aria-invalid')).toBe('true');
    expect(description(steps)).toMatch(/Step limit must be a whole number from 1 to 100/);
    expect(screen.getByLabelText('Page limit').getAttribute('aria-invalid')).toBe('true');
    expect(screen.getByLabelText('Time limit (minutes)').getAttribute('aria-invalid')).toBeNull();
    expect(await storage.get(LIMITS_KEY)).toEqual({});
  });

  it('shows progress against the saved limits', async () => {
    const { storage } = installFakeChrome();
    const run: Run = {
      schemaVersion: RUN_SCHEMA_VERSION,
      agent: TEST_AGENT,
      id: 'r1',
      question: 'Q',
      createdAt: Date.now(),
      status: 'running',
      steps: [],
    };
    await storage.set({
      [runKey('r1')]: run,
      [RUN_INDEX_KEY]: ['r1'],
      [LIMITS_KEY]: { maxSteps: 7, maxPages: 4, maxRunMs: 60_000 },
    });
    render(<SidePanel />);

    expect(await screen.findByText('Step 0 of 7')).toBeTruthy();
  });
});

describe('Settings: Excluded domains', () => {
  it('shows the defaults, which cover mail, banking and the Google account', () => {
    installFakeChrome();
    renderSettings();

    const list = screen.getByRole('textbox', { name: 'Excluded domains' });
    expect((list as HTMLTextAreaElement).value.split('\n')).toEqual(DEFAULT_EXCLUDED_DOMAINS);
    for (const domain of ['mail.google.com', 'accounts.google.com', 'paypal.com'])
      expect((list as HTMLTextAreaElement).value).toContain(domain);
  });

  it('saves an edited list, tidying URLs and repeats', async () => {
    const { storage } = installFakeChrome();
    renderSettings();

    fireEvent.change(screen.getByRole('textbox', { name: 'Excluded domains' }), {
      target: { value: 'https://www.Bank.example/login\nbank.example\n\nmail.example.org' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Save domains' }));

    await waitFor(async () =>
      expect((await storage.get(EXCLUDED_DOMAINS_KEY))[EXCLUDED_DOMAINS_KEY]).toEqual([
        'bank.example',
        'mail.example.org',
      ]),
    );
  });

  it('links an error to a line that is not a domain, and saves nothing', async () => {
    const { storage } = installFakeChrome();
    renderSettings();

    const list = screen.getByRole('textbox', { name: 'Excluded domains' });
    fireEvent.change(list, { target: { value: 'fine.example\nnot a domain' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save domains' }));

    expect(list.getAttribute('aria-invalid')).toBe('true');
    expect(description(list)).toMatch(/not a domain/);
    expect(await storage.get(EXCLUDED_DOMAINS_KEY)).toEqual({});
  });

  it('resets to the defaults', async () => {
    const { storage } = installFakeChrome();
    await storage.set({ [EXCLUDED_DOMAINS_KEY]: ['only.example'] });
    renderSettings();
    // The field is replaced once the stored list has loaded, so look it up each time.
    const list = () => screen.getByRole<HTMLTextAreaElement>('textbox', { name: 'Excluded domains' });
    await waitFor(() => expect(list().value).toBe('only.example'));

    fireEvent.click(screen.getByRole('button', { name: 'Reset to defaults' }));

    await waitFor(async () =>
      expect((await storage.get(EXCLUDED_DOMAINS_KEY))[EXCLUDED_DOMAINS_KEY]).toEqual(
        DEFAULT_EXCLUDED_DOMAINS,
      ),
    );
  });
});

describe('Settings: accessibility', () => {
  it('passes axe in Mock mode and in own-key mode, with errors showing', async () => {
    installFakeChrome();
    const { container } = renderSettings();
    const check = async () => {
      const results = await axe.run(container, {
        // jsdom has no layout or paint, so colour contrast can't be measured.
        rules: { 'color-contrast': { enabled: false }, region: { enabled: false } },
      });
      expect(results.violations.map((v) => `${v.id}: ${v.nodes[0]?.html}`)).toEqual([]);
    };
    await check();

    chooseOwnKey();
    await screen.findByLabelText('Anthropic API key');
    fireEvent.click(screen.getByRole('button', { name: 'Save key' }));
    fireEvent.change(screen.getByLabelText('Step limit'), { target: { value: '0' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save limits' }));
    await within(settingsRegion()).findAllByRole('alert');
    await check();
  });

  it('keeps every control a native, focusable element', () => {
    installFakeChrome();
    renderSettings();
    const settings = screen.getByRole('region', { name: 'Settings' });
    const controls = within(settings).getAllByRole('radio').concat(
      within(settings).getAllByRole('textbox'),
      within(settings).getAllByRole('button'),
    );
    for (const control of controls) expect(control.tabIndex).toBeGreaterThanOrEqual(0);
    expect(controls.length).toBeGreaterThan(6);
  });
});
