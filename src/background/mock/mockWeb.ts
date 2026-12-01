import type { Clock, Web } from '../interfaces';
import { WebFailure } from '../interfaces';
import { fixtureFailures, fixturePages, fixtureSearches } from './fixtures';

const SEARCH_DELAY_MS = 600;
const READ_DELAY_MS = 900;

export function createMockWeb(clock: Clock): Web {
  return {
    async search(query) {
      await clock.sleep(SEARCH_DELAY_MS);
      return fixtureSearches[query] ?? [];
    },
    async readPage(url) {
      await clock.sleep(READ_DELAY_MS);
      const failure = fixtureFailures[url];
      if (failure) throw new WebFailure(failure);
      const page = fixturePages[url];
      if (!page) throw new Error(`Mock web has no page for ${url}`);
      return page;
    },
  };
}
