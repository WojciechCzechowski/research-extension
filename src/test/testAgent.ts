import type { RunAgent } from '../shared/run';
import { DEFAULT_MOCK_SCENARIO } from '../shared/settings';

// The Agent recorded on Runs that tests build by hand (ADR 0013).
export const TEST_AGENT: RunAgent = { mode: 'mock', scenario: DEFAULT_MOCK_SCENARIO };
