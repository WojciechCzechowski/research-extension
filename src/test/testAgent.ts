import type { RunAgent } from '../shared/run';

// The Agent recorded on Runs that tests build by hand (ADR 0013).
export const TEST_AGENT: RunAgent = { mode: 'mock', scenario: 'happyPath' };
