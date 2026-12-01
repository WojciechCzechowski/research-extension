import { z } from 'zod';

// Settings the user chooses in the side panel. The panel writes them to
// chrome.storage.local and the service worker reads them when it needs them.

// The Mock mode scenarios (SPEC.md, "Mock mode"). Each shows one path through
// a Run: the happy path or one of the main failure paths.
export const mockScenarios = ['happyPath', 'promptInjection', 'invalidReply', 'rateLimited'] as const;
const mockScenarioSchema = z.enum(mockScenarios);
export type MockScenario = z.infer<typeof mockScenarioSchema>;

export const MOCK_SCENARIO_KEY = 'mockScenario';
export const DEFAULT_MOCK_SCENARIO: MockScenario = 'happyPath';

export function isMockScenario(value: unknown): value is MockScenario {
  return mockScenarioSchema.safeParse(value).success;
}

// The scenario a stored setting names, or the default when none is stored or
// the stored value isn't a scenario.
export function mockScenarioOf(stored: unknown): MockScenario {
  return isMockScenario(stored) ? stored : DEFAULT_MOCK_SCENARIO;
}

// How each scenario is named in the settings.
export const MOCK_SCENARIO_NAMES: Record<MockScenario, string> = {
  happyPath: 'Happy path',
  promptInjection: 'Prompt injection',
  invalidReply: 'Invalid reply',
  rateLimited: 'Rate limited',
};

// Scenarios that can't be chosen yet: their failure paths arrive in tickets 08
// and 10. The only list of them; Mock mode plays the Happy path for these.
export const UNAVAILABLE_MOCK_SCENARIOS: ReadonlySet<MockScenario> = new Set([
  'invalidReply',
  'rateLimited',
]);
