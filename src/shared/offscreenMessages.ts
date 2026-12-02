import { z } from 'zod';
import { pageSchema, searchResultSchema } from './run';

// What the service worker asks the offscreen document to do. A service worker
// has no DOM, so parsing HTML happens there (ADR 0002). Each request carries
// the HTML as text; nothing the page contains runs.
export const OFFSCREEN_TARGET = 'offscreen' as const;

export const offscreenRequestSchema = z.discriminatedUnion('type', [
  z.object({ target: z.literal(OFFSCREEN_TARGET), type: z.literal('parseSearch'), html: z.string() }),
  z.object({
    target: z.literal(OFFSCREEN_TARGET),
    type: z.literal('extractPage'),
    html: z.string(),
    url: z.string(),
  }),
]);
export type OffscreenRequest = z.infer<typeof offscreenRequestSchema>;

export const offscreenResponseSchema = z.discriminatedUnion('type', [
  // `challenged`: DuckDuckGo answered with a bot check instead of results.
  z.object({ type: z.literal('search'), results: z.array(searchResultSchema), challenged: z.boolean() }),
  // `page` is absent when nothing readable was found.
  z.object({ type: z.literal('page'), page: pageSchema.optional() }),
]);
export type OffscreenResponse = z.infer<typeof offscreenResponseSchema>;
