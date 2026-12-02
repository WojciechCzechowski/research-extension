import { MAX_FAILED_STEPS_IN_A_ROW, MAX_RATE_LIMIT_RETRIES } from './limits';
import type { Retry, RunFailureCode } from './run';

// What the user is told when a Run fails: what happened, then what they can
// do (SPEC.md, "Failures, timeouts and retries"). A retryable failure offers
// Resume; the others need a new Run.
export const RUN_FAILURE_MESSAGES: Record<RunFailureCode, string> = {
  rate_limited: `The model’s service is receiving too many requests, and it was still refusing after ${MAX_RATE_LIMIT_RETRIES} retries. Wait a minute, then resume the Run.`,
  agent_timeout:
    'The model took too long to respond. Resume the Run to try again; it continues from where it stopped.',
  connection_error:
    'The model’s service could not be reached. Check your internet connection, then resume the Run.',
  repeated_step_failures: `${MAX_FAILED_STEPS_IN_A_ROW} Steps in a row failed, so the Run stopped instead of trying more. The network or the sites may be down. Check your connection, then resume the Run.`,
  invalid_agent_reply:
    'The model twice replied with something that isn’t a valid action, so the Run stopped. Start a new Run; if it happens again, try rephrasing the question.',
  auth_failed:
    'The API key was not accepted. Check the key in Settings, then start a new Run.',
  refused:
    'The model declined to research this question. Rephrase the question and start a new Run.',
  request_rejected:
    'The model’s service rejected the request. The chosen model may not be available to your key: pick another model in Settings, then start a new Run.',
};

// Shown while the engine waits to ask the model again after a rate limit.
export function retryMessage(retry: Retry): string {
  const seconds = Math.ceil(retry.delayMs / 1000);
  return `The model’s service is busy (rate limited). Retrying in ${seconds} s (retry ${retry.attempt} of ${MAX_RATE_LIMIT_RETRIES}). You can wait or cancel.`;
}
