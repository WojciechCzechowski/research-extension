import { z } from 'zod';

// The Action contract (ADRs 0004, 0005, 0009). Each Action is a tool the Agent
// can call. These schemas are the single definition of the contract: they give
// the TypeScript types, the runtime validation of the Agent's replies, and the
// tools' JSON Schemas, so the three can't drift apart.

const notes = z
  .string()
  .describe(
    'What you learned from the previous result that matters for the question, in your own words. ' +
      'This is your only memory of earlier pages.',
  );

export const actionArguments = {
  search: z.strictObject({
    notes,
    query: z.string().min(1).describe('The web search query.'),
  }),
  open_page: z.strictObject({
    notes,
    url: z.url().describe('A URL returned by one of this Run’s searches.'),
  }),
  finish: z.strictObject({
    notes,
    language: z
      .string()
      .min(1)
      .describe('BCP-47 tag of the language the Report should be written in, e.g. "en" or "pl".'),
    sourceUrls: z
      .array(z.url())
      .optional()
      .describe('URLs of the Sources you consider most important for the Report.'),
  }),
} as const;

const toolDescriptions: Record<ActionName, string> = {
  search: 'Search the web.',
  open_page: 'Open and read one page from the search results.',
  finish: 'Stop researching so the Report can be written.',
};

export type ActionName = keyof typeof actionArguments;

// An Action is a tool name plus its arguments, as one discriminated union.
export const actionSchema = z.discriminatedUnion('name', [
  actionArguments.search.extend({ name: z.literal('search') }),
  actionArguments.open_page.extend({ name: z.literal('open_page') }),
  actionArguments.finish.extend({ name: z.literal('finish') }),
]);

export type Action = z.infer<typeof actionSchema>;

// Validates a tool call from the Agent. Unknown tools and invalid arguments
// both fail, so callers handle one kind of invalid reply.
export function parseAction(name: string, args: unknown) {
  return actionSchema.safeParse(
    typeof args === 'object' && args !== null ? { ...args, name } : { name },
  );
}

// The tool definitions sent to the model, derived from the same schemas.
export const actionTools = (Object.keys(actionArguments) as ActionName[]).map((name) => ({
  name,
  description: toolDescriptions[name],
  input_schema: z.toJSONSchema(actionArguments[name]),
}));
