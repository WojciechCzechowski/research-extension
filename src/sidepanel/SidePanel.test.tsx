import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { handleCommand } from '../background/handleCommand';
import { isCommand } from '../shared/commands';
import { PING_STATE_KEY } from '../shared/pingState';
import { installFakeChrome } from '../test/fakeChrome';
import { SidePanel } from './SidePanel';

describe('SidePanel', () => {
  it('shows that nothing is stored yet', async () => {
    installFakeChrome();
    render(<SidePanel />);

    expect(await screen.findByRole('status')).toHaveProperty(
      'textContent',
      'No pings stored yet',
    );
  });

  it('sends a ping command when the button is pressed', () => {
    const { sentMessages } = installFakeChrome();
    render(<SidePanel />);

    fireEvent.click(screen.getByRole('button', { name: 'Ping service worker' }));

    expect(sentMessages).toEqual([{ type: 'ping' }]);
  });

  it('updates from storage after the service worker handles the command', async () => {
    const { storage, sentMessages } = installFakeChrome();
    render(<SidePanel />);

    fireEvent.click(screen.getByRole('button', { name: 'Ping service worker' }));
    const command = sentMessages[0];
    if (!isCommand(command)) throw new Error('expected a command');
    await handleCommand(command, storage, () => 0);

    await waitFor(() =>
      expect(screen.getByRole('status').textContent).toMatch(/^Pings stored: 1 /),
    );
    expect(await storage.get(PING_STATE_KEY)).toHaveProperty([PING_STATE_KEY, 'count'], 1);
  });

  it('shows a value that was already stored when the panel opens', async () => {
    const { storage } = installFakeChrome();
    await storage.set({ [PING_STATE_KEY]: { count: 5, lastPingAt: 0 } });

    render(<SidePanel />);

    await waitFor(() =>
      expect(screen.getByRole('status').textContent).toMatch(/^Pings stored: 5 /),
    );
  });
});
