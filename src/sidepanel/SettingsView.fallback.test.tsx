import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { installFakeChrome } from '../test/fakeChrome';
import { SidePanel } from './SidePanel';

// Seam 2: the Settings view keeps its own error boundary. Rendering is made to
// fail by breaking a helper only the settings use.
vi.mock('../shared/settings', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../shared/settings')>()),
  excludedDomainsOf: () => {
    throw new Error('Settings failed');
  },
}));

describe('Settings view fallback', () => {
  afterEach(() => vi.restoreAllMocks());

  it('shows the fallback in place of the settings and still lets the user go back', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    installFakeChrome();
    render(<SidePanel />);

    fireEvent.click(screen.getByRole('button', { name: 'Settings' }));

    expect(screen.getByText('This part of the panel could not be shown.')).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Settings' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Back' }));
    expect(screen.getByRole('textbox', { name: 'Research question' })).toBeTruthy();
  });
});
