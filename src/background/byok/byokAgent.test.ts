import { describe, expect, it } from 'vitest';
import type { KeyProblem } from '../../shared/apiKey';
import { RUN_SCHEMA_VERSION, type Run, type Step } from '../../shared/run';
import type { Model } from '../../shared/settings';
import { AgentFailure, InvalidAgentReply, type ReportBrief } from '../interfaces';
import { createByokAgent } from './byokAgent';
import { TEST_AGENT } from '../../test/testAgent';

// Seam 3: BYOKAgent fed recorded API responses and errors through the real
// SDK, with only `fetch` replaced. The only test that knows about the provider.

const KEY = 'sk-ant-test-0123456789';

type Recorded = { status?: number; body: unknown; headers?: Record<string, string> } | Error;

function setup(replies: Recorded[], settings: { apiKey?: string; model?: Model } = {}) {
  const requests: Array<{ url: string; headers: Headers; body: Record<string, unknown> }> = [];
  const problems: KeyProblem[] = [];
  const fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
    requests.push({
      url: String(input),
      headers: new Headers(init?.headers),
      body: JSON.parse(String(init?.body)) as Record<string, unknown>,
    });
    const reply = replies.shift();
    if (!reply) throw new Error('No recorded reply left');
    if (reply instanceof Error) throw reply;
    const isStream = typeof reply.body === 'string';
    return new Response(isStream ? (reply.body as string) : JSON.stringify(reply.body), {
      status: reply.status ?? 200,
      headers: {
        'content-type': isStream ? 'text/event-stream' : 'application/json',
        ...reply.headers,
      },
    });
  };
  const agent = createByokAgent({
    settings: async () => ({
      apiKey: 'apiKey' in settings ? settings.apiKey : KEY,
      model: settings.model ?? 'claude-opus-5-5',
    }),
    reportKeyProblem: async (problem) => {
      problems.push(problem);
    },
    fetch,
  });
  return { agent, requests, problems };
}

function message(content: unknown[], stopReason: string, stopDetails: unknown = null) {
  return {
    body: {
      id: 'msg_01',
      type: 'message',
      role: 'assistant',
      model: 'claude-opus-5-5',
      content,
      stop_reason: stopReason,
      stop_sequence: null,
      stop_details: stopDetails,
      usage: { input_tokens: 1200, output_tokens: 80 },
    },
  };
}

const toolCall = (name: string, input: unknown) =>
  message(
    [
      { type: 'thinking', thinking: '', signature: 'sig' },
      { type: 'tool_use', id: 'toolu_01', name, input },
    ],
    'tool_use',
  );

const refusal = message([], 'refusal', {
  type: 'refusal',
  category: 'cyber',
  explanation: 'Declined.',
});

const apiError = (status: number, type: string, headers?: Record<string, string>) => ({
  status,
  headers,
  body: { type: 'error', error: { type, message: type } },
});

const searchStep: Step = {
  status: 'done',
  action: { name: 'search', query: 'tidal power output', notes: '' },
  startedAt: 0,
  finishedAt: 1,
  result: {
    type: 'search',
    results: [
      { title: 'La Rance', url: 'https://example.org/rance', snippet: '240 MW since 1966.' },
    ],
  },
};
const pageStep: Step = {
  status: 'done',
  action: { name: 'open_page', url: 'https://example.org/rance', notes: 'La Rance looks most relevant.' },
  startedAt: 1,
  finishedAt: 2,
  result: { type: 'page', title: 'La Rance', text: 'The latest page text.' },
};

function runWith(steps: Step[]): Run {
  return {
    schemaVersion: RUN_SCHEMA_VERSION,
    agent: TEST_AGENT,
    id: 'run-1',
    question: 'How much power do tidal plants produce?',
    createdAt: 0,
    status: 'running',
    steps,
  };
}

async function rejection(promise: Promise<unknown>) {
  try {
    await promise;
  } catch (error) {
    return error;
  }
  throw new Error('Expected a rejection');
}

describe('BYOKAgent decisions', () => {
  it('turns a valid tool call into an Action', async () => {
    const { agent } = setup([toolCall('open_page', { notes: '1 result.', url: 'https://example.org/rance' })]);

    await expect(agent.decide(runWith([searchStep]))).resolves.toEqual({
      name: 'open_page',
      notes: '1 result.',
      url: 'https://example.org/rance',
    });
  });

  it('sends one fresh message with a cached prefix, strict tools and one tool call at most', async () => {
    const { agent, requests } = setup([toolCall('finish', { notes: 'Done.', language: 'en' })]);

    await agent.decide(runWith([searchStep, pageStep]));

    const [request] = requests;
    expect(request?.url).toMatch(/\/v1\/messages(\?beta=true)?$/);
    expect(request?.headers.get('anthropic-dangerous-direct-browser-access')).toBe('true');
    expect(request?.headers.get('anthropic-beta')).toContain('server-side-fallback-2026-07-01');
    const body = request?.body ?? {};
    expect(body).toMatchObject({
      model: 'claude-opus-5-5',
      output_config: { effort: 'medium' },
      fallbacks: 'default',
      tool_choice: { type: 'auto', disable_parallel_tool_use: true },
      system: [{ type: 'text', cache_control: { type: 'ephemeral' } }],
    });
    expect(body.stream).toBeFalsy();
    expect(body.tools).toEqual(
      ['search', 'open_page', 'finish'].map((name) =>
        expect.objectContaining({
          name,
          strict: true,
          input_schema: expect.objectContaining({ additionalProperties: false }),
        }),
      ),
    );
    const messages = body.messages as Array<{ role: string; content: string }>;
    expect(messages).toHaveLength(1);
    expect(messages[0]?.role).toBe('user');
    const content = messages[0]?.content ?? '';
    expect(content).toContain('How much power do tidal plants produce?');
    expect(content).toContain('search: "tidal power output"');
    expect(content).toContain('La Rance looks most relevant.');
    expect(content).toContain('<untrusted_page>');
    expect(content).toContain('The latest page text.');
  });

  it('keeps the model a Run started with', async () => {
    let model: Model = 'claude-sonnet-5-5';
    const requests: Array<Record<string, unknown>> = [];
    const agent = createByokAgent({
      settings: async () => ({ apiKey: KEY, model }),
      reportKeyProblem: async () => {},
      fetch: async (_input, init) => {
        requests.push(JSON.parse(String(init?.body)) as Record<string, unknown>);
        return Response.json(toolCall('search', { notes: '', query: 'q' }).body);
      },
    });

    await agent.decide(runWith([]));
    model = 'claude-haiku-5-5';
    await agent.decide(runWith([searchStep]));
    await agent.decide({ ...runWith([]), id: 'run-2' });

    expect(requests.map((request) => request.model)).toEqual([
      'claude-sonnet-5-5',
      'claude-sonnet-5-5',
      'claude-haiku-5-5',
    ]);
    // Haiku 5.5 has no server-side fallback, so none is asked for.
    expect(requests[2]).not.toHaveProperty('fallbacks');
  });

  it('treats a text reply without a tool call as an invalid reply', async () => {
    const { agent } = setup([message([{ type: 'text', text: 'I would search for…' }], 'end_turn')]);

    expect(await rejection(agent.decide(runWith([])))).toBeInstanceOf(InvalidAgentReply);
  });

  it('treats a tool call that fails validation as an invalid reply', async () => {
    const { agent } = setup([toolCall('open_page', { notes: '', url: 'not a url' })]);

    expect(await rejection(agent.decide(runWith([])))).toBeInstanceOf(InvalidAgentReply);
  });

  it('fails as refused, not retryable, when the model declines', async () => {
    const { agent } = setup([refusal]);

    const error = await rejection(agent.decide(runWith([])));

    expect(error).toBeInstanceOf(AgentFailure);
    expect((error as AgentFailure).code).toBe('refused');
  });

  it('maps a 429 to a retryable rate limit with the wait the service asked for', async () => {
    const { agent } = setup([apiError(429, 'rate_limit_error', { 'retry-after': '7' })]);

    const error = await rejection(agent.decide(runWith([])));

    expect(error).toBeInstanceOf(AgentFailure);
    expect(error).toMatchObject({ code: 'rate_limited', retryAfterMs: 7_000 });
  });

  it('maps an overloaded service to a rate limit, so it is waited for', async () => {
    const { agent } = setup([apiError(529, 'overloaded_error')]);

    expect(await rejection(agent.decide(runWith([])))).toMatchObject({ code: 'rate_limited' });
  });

  it('maps a 401 to auth_failed and reports the key as rejected', async () => {
    const { agent, problems } = setup([apiError(401, 'authentication_error')]);

    const error = await rejection(agent.decide(runWith([])));

    expect(error).toBeInstanceOf(AgentFailure);
    expect((error as AgentFailure).code).toBe('auth_failed');
    expect(problems).toEqual(['rejected']);
  });

  it('fails as auth_failed without a request when no key is saved', async () => {
    const { agent, requests, problems } = setup([], { apiKey: undefined });

    expect(await rejection(agent.decide(runWith([])))).toMatchObject({ code: 'auth_failed' });
    expect(requests).toHaveLength(0);
    expect(problems).toEqual(['missing']);
  });

  it('maps a network failure and a server error to a retryable connection error', async () => {
    const { agent } = setup([new TypeError('Failed to fetch'), apiError(500, 'api_error')]);

    expect(await rejection(agent.decide(runWith([])))).toMatchObject({ code: 'connection_error' });
    expect(await rejection(agent.decide(runWith([])))).toMatchObject({ code: 'connection_error' });
  });

  it('fails as request_rejected, not retryable, when the API rejects the request', async () => {
    const { agent } = setup([apiError(404, 'not_found_error'), apiError(400, 'invalid_request_error')]);

    expect(await rejection(agent.decide(runWith([])))).toMatchObject({ code: 'request_rejected' });
    expect(await rejection(agent.decide(runWith([])))).toMatchObject({ code: 'request_rejected' });
  });
});

// A recorded streaming response, as server-sent events. With `thinking`, the
// text block follows a hidden thinking block that sends that many progress
// frames (`estimated_tokens` only, as with `display: "omitted"`) and a ping.
function sse(texts: string[], stopReason = 'end_turn', thinking = 0) {
  const textIndex = thinking > 0 ? 1 : 0;
  const thinkingBlock: Array<[string, unknown]> =
    thinking > 0
      ? [
          [
            'content_block_start',
            { type: 'content_block_start', index: 0, content_block: { type: 'thinking', thinking: '', signature: '' } },
          ],
          ['ping', { type: 'ping' }],
          ...Array.from({ length: thinking }, (): [string, unknown] => [
            'content_block_delta',
            {
              type: 'content_block_delta',
              index: 0,
              delta: { type: 'thinking_delta', thinking: '', estimated_tokens: 256 },
            },
          ]),
          [
            'content_block_delta',
            { type: 'content_block_delta', index: 0, delta: { type: 'signature_delta', signature: 'sig' } },
          ],
          ['content_block_stop', { type: 'content_block_stop', index: 0 }],
        ]
      : [];
  const events: Array<[string, unknown]> = [
    [
      'message_start',
      {
        type: 'message_start',
        message: {
          id: 'msg_02',
          type: 'message',
          role: 'assistant',
          model: 'claude-opus-5-5',
          content: [],
          stop_reason: null,
          stop_sequence: null,
          stop_details: null,
          usage: { input_tokens: 900, output_tokens: 1 },
        },
      },
    ],
    ...thinkingBlock,
    ['content_block_start', { type: 'content_block_start', index: textIndex, content_block: { type: 'text', text: '' } }],
    ...texts.map((chunk): [string, unknown] => [
      'content_block_delta',
      { type: 'content_block_delta', index: textIndex, delta: { type: 'text_delta', text: chunk } },
    ]),
    ['content_block_stop', { type: 'content_block_stop', index: textIndex }],
    [
      'message_delta',
      {
        type: 'message_delta',
        delta: { stop_reason: stopReason, stop_sequence: null, stop_details: null },
        usage: { output_tokens: 40 },
      },
    ],
    ['message_stop', { type: 'message_stop' }],
  ];
  return { body: events.map(([event, data]) => `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`).join('') };
}

const brief: ReportBrief = {
  runId: 'run-1',
  question: 'How much power do tidal plants produce?',
  language: 'en',
  notes: ['La Rance makes 500 GWh a year.'],
  sources: [{ number: 1, url: 'https://example.org/rance', title: 'La Rance', excerpt: 'About 500 GWh.' }],
};

async function collect(stream: AsyncIterable<string>) {
  const chunks: string[] = [];
  for await (const chunk of stream) chunks.push(chunk);
  return chunks;
}

describe('BYOKAgent Report', () => {
  it('streams the Report text as it arrives', async () => {
    const { agent, requests } = setup([sse(['La Rance ', 'makes 500 GWh [1].'])]);

    await expect(collect(agent.writeReport(brief))).resolves.toEqual(['La Rance ', 'makes 500 GWh [1].']);
    const body = requests[0]?.body ?? {};
    expect(body).toMatchObject({ stream: true, output_config: { effort: 'medium' }, fallbacks: 'default' });
    const [first] = body.messages as Array<{ content: string }>;
    expect(first?.content).toContain('[1] La Rance');
    expect(first?.content).toContain('<untrusted_sources>');
  });

  it('signals activity while the model thinks, so a long think is not taken for a stall', async () => {
    const { agent, requests } = setup([sse(['La Rance ', 'makes 500 GWh [1].'], 'end_turn', 2)]);

    const chunks = await collect(agent.writeReport(brief));
    // Empty chunks are activity: the model is thinking. They come before the
    // text, and only text makes up the Report.
    const firstText = chunks.findIndex((chunk) => chunk !== '');
    expect(firstText).toBeGreaterThan(0);
    expect(chunks.slice(0, firstText).every((chunk) => chunk === '')).toBe(true);
    expect(chunks.join('')).toBe('La Rance makes 500 GWh [1].');
    // Hidden thinking sends progress frames only with this beta.
    expect(requests[0]?.headers.get('anthropic-beta')).toContain('thinking-token-count-2026-05-13');
  });

  it('asks for thinking progress on Haiku too, which has no fallback beta', async () => {
    const { agent, requests } = setup([sse(['Done.'])], { model: 'claude-haiku-5-5' });

    await collect(agent.writeReport(brief));
    expect(requests[0]?.headers.get('anthropic-beta')).toBe('thinking-token-count-2026-05-13');
    expect(requests[0]?.body).not.toHaveProperty('fallbacks');
  });

  it('fails as refused when the whole fallback chain declines', async () => {
    const { agent } = setup([sse([], 'refusal')]);

    expect(await rejection(collect(agent.writeReport(brief)))).toMatchObject({ code: 'refused' });
  });

  it('maps a rate limit on the Report request to a retryable failure', async () => {
    const { agent } = setup([apiError(429, 'rate_limit_error', { 'retry-after-ms': '1500' })]);

    expect(await rejection(collect(agent.writeReport(brief)))).toMatchObject({
      code: 'rate_limited',
      retryAfterMs: 1_500,
    });
  });
});
