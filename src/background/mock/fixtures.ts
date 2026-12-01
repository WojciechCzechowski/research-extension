import type { SearchResult } from '../../shared/run';
import type { Page } from '../interfaces';

// The fake web that Mock mode browses. Bundled with the extension, so Mock
// mode works offline. Ticket 04 grows this into the Happy path scenario.

export const fixtureSearchResults: SearchResult[] = [
  {
    title: 'Tidal power: how it works and how much it produces',
    url: 'https://energy.example.org/tidal-power',
    snippet: 'Tidal power plants turn the rise and fall of the sea into electricity.',
  },
];

export const fixturePages: Record<string, Page> = {
  'https://energy.example.org/tidal-power': {
    title: 'Tidal power: how it works and how much it produces',
    text:
      'Tidal power plants turn the rise and fall of the sea into electricity. ' +
      'The La Rance plant in France, opened in 1966, has a capacity of 240 MW ' +
      'and produces about 500 GWh a year. Output is predictable but limited to ' +
      'sites with a large tidal range.',
  },
};
