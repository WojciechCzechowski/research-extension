import Anthropic from '@anthropic-ai/sdk';
import { transformJSONSchema } from '@anthropic-ai/sdk/lib/transform-json-schema';
import type { KeyProblem } from '../../shared/apiKey';
import { actionTools, parseAction, type Action } from '../../shared/contract';
import { TIMEOUTS } from '../../shared/limits';
import type { Model } from '../../shared/settings';
import { AgentFailure, InvalidAgentReply, type Agent } from '../interfaces';
import { DECISION_SYSTEM_PROMPT, decisionMessage, REPORT_SYSTEM_PROMPT, reportMessage } from './prompts';

// The own-key Agent: the only module that knows about the model provider
// (SPEC.md, "Model integration"). It calls the Anthropic API straight from the
// browser with the user's own key (ADR 0009), never retries (the engine does,
// ADR 0012), and turns everything the SDK can report into the Agent interface's
// failures: `AgentFailure` or `InvalidAgentReply`.

export type ByokSettings = { apiKey: string | undefined; model: Model };

export type ByokOptions = {
  // Read when a Run first asks for a decision or a Report. The model then stays
  // the same for the rest of that Run while this service worker lives.
  settings: () => Promise<ByokSettings>;
  // Told when the key is missing or not accepted, so the panel can say so
  // next to the key field.
  reportKeyProblem: (problem: KeyProblem) => Promise<void>;
  // For tests: recorded responses instead of the network.
  fetch?: typeof fetch;
};

const DECISION_MAX_TOKENS = 16_000;
const REPORT_MAX_TOKENS = 32_000;
// Opus 5.5's default; set explicitly so every model researches at the same depth.
const EFFORT = 'medium';
// How long the SDK waits for a response to start, for both requests. In the
// TypeScript SDK this covers the wait for response headers, not the whole
// stream, so a long Report is not cut off; the engine times out a slow decision
// and a silent Report stream itself (ADR 0012). Without it the SDK would wait
// up to 10 minutes.
const RESPONSE_START_TIMEOUT_MS = TIMEOUTS.decisionMs;

// A refused request is re-run on a fallback model inside the same call. Haiku
// 5.5 has no server-side fallback, so its refusals end the Run straight away.
const FALLBACK_BETA = 'server-side-fallback-2026-07-01';
// The fallback where the model has one, and the betas a request needs: the
// fallback's and any `others`.
function fallbackAndBetas(model: Model, others: string[]) {
  if (model === 'claude-haiku-5-5') return others.length ? { betas: others } : {};
  return { betas: [FALLBACK_BETA, ...others], fallbacks: 'default' as const };
}

// Every model thinks before it writes, and the thinking is hidden by default,
// so a long think sends no text and almost no events (the SDK drops pings).
// This beta adds periodic progress frames to hidden thinking, which the Report
// stream passes on as activity so the engine's silence timer does not fail a
// model that is still working (ADR 0012).
const THINKING_PROGRESS_BETA = 'thinking-token-count-2026-05-13';

// The Action tools, strict so the model's arguments always match the schema.
// `transformJSONSchema` moves the constraints strict mode doesn't support (such
// as `minLength`) into the descriptions; `parseAction` still enforces them.
const tools: Anthropic.Beta.BetaTool[] = actionTools.map((tool) => ({
  name: tool.name,
  description: tool.description,
  input_schema: transformJSONSchema(tool.input_schema) as Anthropic.Beta.BetaTool.InputSchema,
  strict: true,
}));

// The system prompt ends the stable prefix (tools, then system), so the
// breakpoint on it caches both across the decisions of a Run (ADR 0010). A
// prefix shorter than the model's minimum cacheable length is silently not
// cached; the request is still correct.
const cachedSystem = (text: string): Anthropic.Beta.BetaTextBlockParam[] => [
  { type: 'text', text, cache_control: { type: 'ephemeral' } },
];

export function createByokAgent(options: ByokOptions): Agent {
  const modelByRun = new Map<string, Model>();

  async function clientFor(runId: string) {
    const settings = await options.settings();
    if (!settings.apiKey) {
      await options.reportKeyProblem('missing');
      throw new AgentFailure('auth_failed');
    }
    const model = modelByRun.get(runId) ?? settings.model;
    modelByRun.set(runId, model);
    const client = new Anthropic({
      apiKey: settings.apiKey,
      // The key is the user's own and stays on their machine (ADR 0009).
      dangerouslyAllowBrowser: true,
      maxRetries: 0,
      timeout: RESPONSE_START_TIMEOUT_MS,
      ...(options.fetch && { fetch: options.fetch }),
    });
    return { client, model };
  }

  // Maps an SDK error onto the Agent's failures. Errors that don't come from
  // the SDK are returned unchanged: they are bugs, not service failures.
  async function toAgentError(error: unknown): Promise<unknown> {
    if (error instanceof Anthropic.AuthenticationError || error instanceof Anthropic.PermissionDeniedError) {
      await options.reportKeyProblem('rejected');
      return new AgentFailure('auth_failed');
    }
    // 529 means the service is overloaded: wait and retry, like a rate limit.
    if (error instanceof Anthropic.RateLimitError || (error instanceof Anthropic.APIError && error.status === 529))
      return new AgentFailure('rate_limited', retryAfterMs(error.headers));
    if (
      error instanceof Anthropic.APIConnectionError ||
      error instanceof Anthropic.InternalServerError
    )
      return new AgentFailure('connection_error');
    // Any other answer from the API (400, 404, 413…) won't change on a retry.
    if (error instanceof Anthropic.APIError) return new AgentFailure('request_rejected');
    return error;
  }

  return {
    async decide(run): Promise<Action> {
      const { client, model } = await clientFor(run.id);
      let response: Anthropic.Beta.BetaMessage;
      try {
        // A fresh single-message request per decision (ADR 0010).
        response = await client.beta.messages.create({
          model,
          max_tokens: DECISION_MAX_TOKENS,
          output_config: { effort: EFFORT },
          ...fallbackAndBetas(model, []),
          system: cachedSystem(DECISION_SYSTEM_PROMPT),
          tools,
          tool_choice: { type: 'auto', disable_parallel_tool_use: true },
          messages: [{ role: 'user', content: decisionMessage(run) }],
        });
      } catch (error) {
        throw await toAgentError(error);
      }
      // The stop reason comes first: a refused reply's content is not a decision.
      if (response.stop_reason === 'refusal') throw new AgentFailure('refused');
      const calls = response.content.filter((block) => block.type === 'tool_use');
      const [call] = calls;
      if (response.stop_reason !== 'tool_use' || calls.length !== 1 || !call)
        throw new InvalidAgentReply();
      const parsed = parseAction(call.name, call.input);
      if (!parsed.success) throw new InvalidAgentReply();
      return parsed.data;
    },

    async *writeReport(brief) {
      const { client, model } = await clientFor(brief.runId);
      let stream: ReturnType<typeof client.beta.messages.stream> | undefined;
      try {
        stream = client.beta.messages.stream({
          model,
          max_tokens: REPORT_MAX_TOKENS,
          output_config: { effort: EFFORT },
          ...fallbackAndBetas(model, [THINKING_PROGRESS_BETA]),
          system: cachedSystem(REPORT_SYSTEM_PROMPT),
          messages: [{ role: 'user', content: reportMessage(brief) }],
        });
        for await (const event of stream) {
          if (event.type === 'content_block_delta' && event.delta.type === 'text_delta')
            yield event.delta.text;
          // Thinking is activity, not Report text: an empty chunk.
          else if (isThinking(event)) yield '';
        }
        const final = await stream.finalMessage();
        if (final.stop_reason === 'refusal') throw new AgentFailure('refused');
      } catch (error) {
        throw error instanceof AgentFailure ? error : await toAgentError(error);
      } finally {
        // Ends the request when the engine stops reading (cancel or timeout).
        stream?.abort();
      }
    },
  };
}

// The thinking block opening, a progress frame or its closing signature.
function isThinking(event: Anthropic.Beta.BetaRawMessageStreamEvent): boolean {
  if (event.type === 'content_block_start') return event.content_block.type === 'thinking';
  if (event.type === 'content_block_delta')
    return event.delta.type === 'thinking_delta' || event.delta.type === 'signature_delta';
  return false;
}

// How long the service asked us to wait, from `retry-after-ms` or `retry-after`
// (seconds or an HTTP date).
function retryAfterMs(headers: Headers | undefined): number | undefined {
  const ms = Number(headers?.get('retry-after-ms'));
  if (Number.isFinite(ms) && ms > 0) return ms;
  const value = headers?.get('retry-after');
  if (!value) return undefined;
  const seconds = Number(value);
  if (Number.isFinite(seconds)) return seconds >= 0 ? seconds * 1000 : undefined;
  const date = Date.parse(value);
  return Number.isNaN(date) ? undefined : Math.max(0, date - Date.now());
}
