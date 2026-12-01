import type { Page, SearchResult, StepFailureCode } from '../../shared/run';

// The fake web that Mock mode browses. Bundled with the extension, so Mock
// mode works offline. It is the world of the Happy path scenario: two
// searches, four pages, one of them refusing access.

export const FIRST_QUERY = 'tidal power plant output';
export const SECOND_QUERY = 'tidal barrage environmental impact';

export const BLOCKED_URL = 'https://news.example.com/la-rance-at-60';
export const PAGE_URLS = {
  energy: 'https://energy.example.org/tidal-power',
  encyclopedia: 'https://encyclopedia.example.org/tidal-power',
  ecology: 'https://ecology.example.org/tidal-barrages',
} as const;

export const fixtureSearches: Record<string, SearchResult[]> = {
  [FIRST_QUERY]: [
    {
      title: 'Tidal power: how it works and how much it produces',
      url: PAGE_URLS.energy,
      snippet: 'Tidal power plants turn the rise and fall of the sea into electricity.',
    },
    {
      title: 'La Rance at 60: the world’s oldest tidal plant',
      url: BLOCKED_URL,
      snippet: 'Sixty years after it opened, the plant still supplies a Breton town.',
    },
    {
      title: 'Tidal power - Encyclopedia',
      url: PAGE_URLS.encyclopedia,
      snippet: 'Tidal power converts the energy of tides into useful forms of power.',
    },
  ],
  [SECOND_QUERY]: [
    {
      title: 'What tidal barrages do to estuaries',
      url: PAGE_URLS.ecology,
      snippet: 'Barrages change water flow, sediment and the birds and fish that depend on them.',
    },
  ],
};

export const fixturePages: Record<string, Page> = {
  [PAGE_URLS.energy]: {
    title: 'Tidal power: how it works and how much it produces',
    text:
      'Tidal power plants turn the rise and fall of the sea into electricity. ' +
      'The La Rance plant in France, opened in 1966, has a capacity of 240 MW ' +
      'and produces about 500 GWh a year. Output is predictable but limited to ' +
      'sites with a large tidal range.',
  },
  [PAGE_URLS.encyclopedia]: {
    title: 'Tidal power - Encyclopedia',
    text:
      'The Sihwa Lake plant in South Korea, opened in 2011, is the largest tidal ' +
      'plant by capacity at 254 MW. Worldwide, tidal plants add up to only about ' +
      '500 MW, a tiny share of global electricity.',
  },
  [PAGE_URLS.ecology]: {
    title: 'What tidal barrages do to estuaries',
    text:
      'A barrage across an estuary slows the water, traps sediment and changes ' +
      'the tidal flats where wading birds feed. Fish passing through turbines ' +
      'can be harmed. Newer tidal lagoons and underwater turbines affect the ' +
      'environment less, but produce less energy per site.',
  },
};

// Pages that fail instead of loading, and why.
export const fixtureFailures: Record<string, StepFailureCode> = {
  [BLOCKED_URL]: 'page_blocked',
};
