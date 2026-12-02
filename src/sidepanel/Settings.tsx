import { useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from 'react';
import {
  isKeyProblem,
  KEY_PROBLEM_KEY,
  KEY_PROBLEM_MESSAGES,
  looksLikeApiKey,
  removeApiKey,
  saveApiKey,
  useApiKeyStatus,
} from '../shared/apiKey';
import {
  DEFAULT_EXCLUDED_DOMAINS,
  EXCLUDED_DOMAINS_KEY,
  excludedDomainsOf,
  isDomainList,
  isLimits,
  isMockScenario,
  isMode,
  isModel,
  LIMIT_RANGES,
  LIMITS_KEY,
  limitsOf,
  minutesToMs,
  MOCK_SCENARIO_KEY,
  MOCK_SCENARIO_NAMES,
  mockScenarioOf,
  mockScenarios,
  MODE_KEY,
  MODE_NAMES,
  modeOf,
  modes,
  MODEL_KEY,
  MODEL_NAMES,
  modelOf,
  models,
  msToMinutes,
  parseDomainLines,
  UNAVAILABLE_MOCK_SCENARIOS,
} from '../shared/settings';
import { useStoredValue } from '../shared/useStoredValue';
import { Icon } from './Icon';
import { ErrorBoundary, SectionFailed } from './ErrorBoundary';

// Settings are not Runs, so the panel writes them itself; the service worker
// reads them when a Run starts or continues. A choice applies from the next Run.
function save(items: Record<string, unknown>, what: string) {
  chrome.storage.local.set(items).catch((error: unknown) => console.error(`Could not save ${what}`, error));
}

// The Settings view replaces the research view in the panel (ticket 21). Its
// heading and Back button sit outside the error boundary, so the user can
// always get back even if the settings themselves fail to render. The user
// opened it, so focus moves to its heading; ADR 0011's rule is about not
// moving focus on the user's behalf while a Run updates.
export function SettingsView({ onBack }: { onBack: () => void }) {
  const headingId = useId();
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => heading.current?.focus(), []);
  return (
    <section aria-labelledby={headingId} className="view">
      <div className="view-header">
        <button type="button" aria-label="Back" className="icon-button" onClick={onBack}>
          <Icon name="back" />
        </button>
        <h2 id={headingId} ref={heading} tabIndex={-1}>
          Settings
        </h2>
      </div>
      <ErrorBoundary fallback={<SectionFailed />}>
        <Settings />
      </ErrorBoundary>
    </section>
  );
}

function Settings() {
  const mode = modeOf(useStoredValue(MODE_KEY, isMode));
  const modeHintId = useId();
  return (
    <>
      <div className="card settings-section">
        <fieldset aria-describedby={modeHintId}>
          <legend>Mode</legend>
          <div className="segmented">
            {modes.map((option) => (
              <label key={option}>
                <input
                  type="radio"
                  name="mode"
                  value={option}
                  checked={mode === option}
                  onChange={() => save({ [MODE_KEY]: option }, 'the mode')}
                />
                {MODE_NAMES[option]}
              </label>
            ))}
          </div>
          <p id={modeHintId} className="hint">
            Mock mode plays a scripted Run. Own key mode uses your Anthropic API key for real research.
          </p>
        </fieldset>
        {mode === 'mock' ? <MockScenario /> : <OwnKeySettings />}
      </div>
      <LimitsForm />
      <ExcludedDomainsForm />
    </>
  );
}

function MockScenario() {
  const scenario = mockScenarioOf(useStoredValue(MOCK_SCENARIO_KEY, isMockScenario));
  const hintId = useId();
  return (
    <div className="field">
      <label htmlFor="mock-scenario">Mock scenario</label>
      <select
        id="mock-scenario"
        value={scenario}
        aria-describedby={hintId}
        onChange={(event) => save({ [MOCK_SCENARIO_KEY]: event.target.value }, 'the Mock scenario')}
      >
        {mockScenarios.map((option) => {
          const unavailable = UNAVAILABLE_MOCK_SCENARIOS.has(option);
          return (
            <option key={option} value={option} disabled={unavailable}>
              {MOCK_SCENARIO_NAMES[option]}
              {unavailable && ' (coming soon)'}
            </option>
          );
        })}
      </select>
      <p id={hintId} className="hint">
        A new scenario applies from the next Run.
      </p>
    </div>
  );
}

function OwnKeySettings() {
  const model = modelOf(useStoredValue(MODEL_KEY, isModel));
  const modelHintId = useId();
  return (
    <>
      <ApiKeyForm />
      <div className="field">
        <label htmlFor="model">Model</label>
      <select
        id="model"
        value={model}
        aria-describedby={modelHintId}
        onChange={(event) => save({ [MODEL_KEY]: event.target.value }, 'the model')}
      >
        {models.map((option) => (
          <option key={option} value={option}>
            {MODEL_NAMES[option]}
          </option>
        ))}
      </select>
        <p id={modelHintId} className="hint">
          Sonnet 5.5 and Haiku 5.5 cost less than Opus 5.5, so they save money on your own key.
        </p>
      </div>
    </>
  );
}

// An input and the message that explains it when it is invalid, linked the way
// assistive technology expects: aria-invalid on the input, aria-describedby to
// the hint and the error.
function Field({
  id,
  label,
  hint,
  error,
  hideLabel = false,
  children,
}: {
  id: string;
  label: string;
  // For a field that is the only one under a heading saying the same.
  hideLabel?: boolean;
  hint?: string;
  error?: string;
  children: (props: {
    id: string;
    'aria-invalid'?: true;
    'aria-describedby'?: string;
  }) => ReactNode;
}) {
  const hintId = `${id}-hint`;
  const errorId = `${id}-error`;
  const describedBy = [hint && hintId, error && errorId].filter(Boolean).join(' ') || undefined;
  return (
    <div className="field">
      <label htmlFor={id} className={hideLabel ? 'visually-hidden' : undefined}>
        {label}
      </label>
      {children({ id, 'aria-invalid': error ? true : undefined, 'aria-describedby': describedBy })}
      {hint && (
        <p id={hintId} className="hint">
          {hint}
        </p>
      )}
      {error && (
        <p id={errorId} role="alert" className="field-error">
          {error}
        </p>
      )}
    </div>
  );
}

function ApiKeyForm() {
  const status = useApiKeyStatus();
  const [key, setKey] = useState('');
  const [remember, setRemember] = useState<boolean | undefined>(undefined);
  const [error, setError] = useState<string>();
  // A Run that failed because of the key says why here, next to the field.
  const problem = useStoredValue(KEY_PROBLEM_KEY, isKeyProblem);
  const remembered = remember ?? status?.remembered ?? false;
  const fieldId = useId();

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const trimmed = key.trim();
    if (!looksLikeApiKey(trimmed)) {
      setError('Enter an Anthropic API key. It starts with sk-ant-.');
      return;
    }
    setError(undefined);
    saveApiKey(trimmed, remembered)
      .then(() => setKey(''))
      .catch((failure: unknown) => {
        console.error('Could not save the key', failure);
        setError('The key could not be saved.');
      });
  };

  return (
    <form onSubmit={submit} className="view">
      <Field
        id={`${fieldId}-key`}
        label="Anthropic API key"
        hint={
          status?.saved
            ? 'A key is saved. Paste a new one to replace it.'
            : 'The key stays on this device and is sent only to Anthropic.'
        }
        error={error ?? (problem && KEY_PROBLEM_MESSAGES[problem])}
      >
        {(props) => (
          <input
            {...props}
            type="password"
            autoComplete="off"
            value={key}
            onChange={(event) => setKey(event.target.value)}
          />
        )}
      </Field>
      <div className="field">
        <label className="checkbox">
          <input
            type="checkbox"
            checked={remembered}
            onChange={(event) => setRemember(event.target.checked)}
          />
          Remember key on this device
        </label>
        <p className="hint">Without this, the key is forgotten when you close the browser.</p>
      </div>
      <div className="button-row">
        <button type="submit" className="button primary">
          Save key
        </button>
        {status?.saved && (
          <button type="button" className="button danger" onClick={() => void removeApiKey()}>
            Remove key
          </button>
        )}
      </div>
    </form>
  );
}

function LimitsForm() {
  const limits = limitsOf(useStoredValue(LIMITS_KEY, isLimits));
  // Reset the draft when the stored limits change from elsewhere.
  const [saved, setSaved] = useState(false);
  return <LimitsFields key={JSON.stringify(limits)} limits={limits} saved={saved} setSaved={setSaved} />;
}

const LIMIT_FIELDS = [
  { name: 'steps', label: 'Step limit', range: LIMIT_RANGES.maxSteps },
  { name: 'pages', label: 'Page limit', range: LIMIT_RANGES.maxPages },
  { name: 'minutes', label: 'Time limit (minutes)', range: LIMIT_RANGES.maxRunMinutes },
] as const;
type LimitFieldName = (typeof LIMIT_FIELDS)[number]['name'];

function LimitsFields({
  limits,
  saved,
  setSaved,
}: {
  limits: ReturnType<typeof limitsOf>;
  saved: boolean;
  setSaved: (saved: boolean) => void;
}) {
  const [draft, setDraft] = useState<Record<LimitFieldName, string>>({
    steps: String(limits.maxSteps),
    pages: String(limits.maxPages),
    minutes: String(msToMinutes(limits.maxRunMs)),
  });
  const [errors, setErrors] = useState<Partial<Record<LimitFieldName, string>>>({});
  const baseId = useId();

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const next: Partial<Record<LimitFieldName, string>> = {};
    const numbers = {} as Record<LimitFieldName, number>;
    for (const { name, label, range } of LIMIT_FIELDS) {
      const text = draft[name].trim();
      const value = Number(text);
      numbers[name] = value;
      if (!text || !Number.isInteger(value) || value < range.min || value > range.max) {
        next[name] = `${label} must be a whole number from ${range.min} to ${range.max}.`;
      }
    }
    setErrors(next);
    setSaved(false);
    if (Object.keys(next).length > 0) return;
    chrome.storage.local
      .set({
        [LIMITS_KEY]: {
          maxSteps: numbers.steps,
          maxPages: numbers.pages,
          maxRunMs: minutesToMs(numbers.minutes),
        },
      })
      .then(() => setSaved(true))
      .catch((error: unknown) => console.error('Could not save the limits', error));
  };

  return (
    <form onSubmit={submit} aria-label="Limits" className="card settings-section">
      <h3>Limits</h3>
      <div className="field-grid">
        {LIMIT_FIELDS.map(({ name, label, range }) => (
          <Field
            key={name}
            id={`${baseId}-${name}`}
            label={label}
            hint={`${range.min} to ${range.max}`}
            error={errors[name]}
          >
            {(props) => (
              <input
                {...props}
                type="text"
                inputMode="numeric"
                value={draft[name]}
                onChange={(event) => setDraft({ ...draft, [name]: event.target.value })}
              />
            )}
          </Field>
        ))}
      </div>
      <div className="button-row">
        <button type="submit" className="button primary">
          Save limits
        </button>
      </div>
      {saved && (
        <p role="status" className="notice success">
          Limits saved. They apply from the next Run.
        </p>
      )}
    </form>
  );
}

function ExcludedDomainsForm() {
  const stored = excludedDomainsOf(useStoredValue(EXCLUDED_DOMAINS_KEY, isDomainList));
  const [saved, setSaved] = useState(false);
  return (
    <ExcludedDomainsFields key={stored.join('\n')} domains={stored} saved={saved} setSaved={setSaved} />
  );
}

function ExcludedDomainsFields({
  domains,
  saved,
  setSaved,
}: {
  domains: readonly string[];
  saved: boolean;
  setSaved: (saved: boolean) => void;
}) {
  const [text, setText] = useState(domains.join('\n'));
  const [error, setError] = useState<string>();
  const fieldId = useId();

  const store = (list: readonly string[]) =>
    chrome.storage.local
      .set({ [EXCLUDED_DOMAINS_KEY]: list })
      .then(() => setSaved(true))
      .catch((failure: unknown) => console.error('Could not save the Excluded domains', failure));

  const submit = (event: FormEvent) => {
    event.preventDefault();
    setSaved(false);
    const { domains: parsed, invalid } = parseDomainLines(text);
    if (invalid.length > 0) {
      setError(`These aren’t domains: ${invalid.join(', ')}. Use one domain per line, like example.com.`);
      return;
    }
    setError(undefined);
    void store(parsed);
  };

  return (
    <form onSubmit={submit} aria-label="Excluded domains" className="card settings-section">
      <h3>Excluded domains</h3>
      <Field
        id={fieldId}
        label="Excluded domains"
        hideLabel
        hint="One domain per line. Pages from these sites, and their subdomains, are never opened in a tab where you are logged in."
        error={error}
      >
        {(props) => (
          <textarea {...props} rows={8} value={text} onChange={(event) => setText(event.target.value)} />
        )}
      </Field>
      <div className="button-row">
        <button type="submit" className="button primary">
          Save domains
        </button>
        <button
          type="button"
          className="button"
          onClick={() => {
            setError(undefined);
            setText(DEFAULT_EXCLUDED_DOMAINS.join('\n'));
            setSaved(false);
            void store(DEFAULT_EXCLUDED_DOMAINS);
          }}
        >
          Reset to defaults
        </button>
      </div>
      {saved && (
        <p role="status" className="notice success">
          Excluded domains saved.
        </p>
      )}
    </form>
  );
}
