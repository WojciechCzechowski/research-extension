import { z } from 'zod';
import { DEFAULT_LIMITS, type Limits } from './limits';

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

// Scenarios that can't be chosen yet; the only list of them. Mock mode plays
// the Happy path for these. Every scenario is available now.
export const UNAVAILABLE_MOCK_SCENARIOS: ReadonlySet<MockScenario> = new Set();

// ---- Mode, model, limits, Excluded domains (ticket 13) ----

export const MODE_KEY = 'mode';
export const modes = ['mock', 'ownKey'] as const;
export type Mode = (typeof modes)[number];
export const DEFAULT_MODE: Mode = 'mock';
export const MODE_NAMES: Record<Mode, string> = { mock: 'Mock mode', ownKey: 'Own key' };

export function modeOf(stored: unknown): Mode {
  return modes.find((mode) => mode === stored) ?? DEFAULT_MODE;
}
export function isMode(value: unknown): value is Mode {
  return modes.some((mode) => mode === value);
}

export const MODEL_KEY = 'model';
export const models = ['claude-opus-5-5', 'claude-sonnet-5-5', 'claude-haiku-5-5'] as const;
export type Model = (typeof models)[number];
export const DEFAULT_MODEL: Model = 'claude-opus-5-5';
export const MODEL_NAMES: Record<Model, string> = {
  'claude-opus-5-5': 'Opus 5.5',
  'claude-sonnet-5-5': 'Sonnet 5.5',
  'claude-haiku-5-5': 'Haiku 5.5',
};
export function isModel(value: unknown): value is Model {
  return models.some((model) => model === value);
}
export function modelOf(stored: unknown): Model {
  return isModel(stored) ? stored : DEFAULT_MODEL;
}

// The limits a Run works within, as the user set them. Stored whole, in the
// units the engine uses (milliseconds for time).
export const LIMITS_KEY = 'limits';
export const LIMIT_RANGES = {
  maxSteps: { min: 1, max: 100 },
  maxPages: { min: 1, max: 50 },
  maxRunMinutes: { min: 1, max: 60 },
} as const;
const MS_PER_MINUTE = 60_000;

const limitsSchema = z.object({
  maxSteps: z.int().min(LIMIT_RANGES.maxSteps.min).max(LIMIT_RANGES.maxSteps.max),
  maxPages: z.int().min(LIMIT_RANGES.maxPages.min).max(LIMIT_RANGES.maxPages.max),
  maxRunMs: z
    .int()
    .min(LIMIT_RANGES.maxRunMinutes.min * MS_PER_MINUTE)
    .max(LIMIT_RANGES.maxRunMinutes.max * MS_PER_MINUTE),
});

export function isLimits(value: unknown): value is Limits {
  return limitsSchema.safeParse(value).success;
}
// The stored limits, or the defaults when none are stored or they are invalid.
export function limitsOf(stored: unknown): Limits {
  const parsed = limitsSchema.safeParse(stored);
  return parsed.success ? parsed.data : { ...DEFAULT_LIMITS };
}
export const msToMinutes = (ms: number) => Math.round(ms / MS_PER_MINUTE);
export const minutesToMs = (minutes: number) => minutes * MS_PER_MINUTE;

// Sites that never get a logged-in tab (SPEC.md, "Excluded domains"). A domain
// covers its subdomains. Ticket 16's tab fallback reads this list.
export const EXCLUDED_DOMAINS_KEY = 'excludedDomains';
export const DEFAULT_EXCLUDED_DOMAINS: readonly string[] = [
  'mail.google.com',
  'accounts.google.com',
  'myaccount.google.com',
  'outlook.live.com',
  'outlook.office.com',
  'mail.yahoo.com',
  'mail.proton.me',
  'paypal.com',
  'chase.com',
  'bankofamerica.com',
  'wellsfargo.com',
];

const domainSchema = z
  .string()
  .regex(/^(?=.{1,253}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/, 'not a domain name');
const domainsSchema = z.array(domainSchema);

export function isDomainList(value: unknown): value is string[] {
  return domainsSchema.safeParse(value).success;
}
export function excludedDomainsOf(stored: unknown): readonly string[] {
  return isDomainList(stored) ? stored : DEFAULT_EXCLUDED_DOMAINS;
}

// Whether a URL is on an Excluded domain or one of its subdomains. A URL that
// cannot be read counts as excluded: when in doubt, no logged-in tab.
export function isExcludedUrl(url: string, domains: readonly string[]): boolean {
  let host: string;
  try {
    host = new URL(url).hostname.toLowerCase().replace(/\.$/, '');
  } catch {
    return true;
  }
  return domains.some((domain) => host === domain || host.endsWith(`.${domain}`));
}

// One domain per line. Accepts a pasted URL or a leading "www.", lower-cases,
// and drops blanks and repeats. Lines that aren't domains come back as errors.
export function parseDomainLines(text: string): { domains: string[]; invalid: string[] } {
  const domains = new Set<string>();
  const invalid: string[] = [];
  for (const line of text.split(/\r?\n/)) {
    const entry = line.trim().toLowerCase();
    if (!entry) continue;
    const host = entry.replace(/^[a-z]+:\/\//, '').replace(/[/?#].*$/, '').replace(/^www\./, '');
    if (domainSchema.safeParse(host).success) domains.add(host);
    else invalid.push(line.trim());
  }
  return { domains: [...domains], invalid };
}
