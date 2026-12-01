import type { Clock, Web } from '../interfaces';
import { fixturePages, fixtureSearchResults } from './fixtures';

const SEARCH_DELAY_MS = 600;
const READ_DELAY_MS = 900;

// Every search returns the same fixture results; pages come from the fixtures.
export function createMockWeb(clock: Clock): Web {
  return {
    async search() {
      await clock.sleep(SEARCH_DELAY_MS);
      return fixtureSearchResults;
    },
    async readPage(url) {
      await clock.sleep(READ_DELAY_MS);
      const page = fixturePages[url];
      // Typed page failures arrive in ticket 04.
      if (!page) throw new Error(`Mock web has no page for ${url}`);
      return page;
    },
  };
}
