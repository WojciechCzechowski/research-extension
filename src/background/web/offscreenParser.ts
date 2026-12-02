import {
  OFFSCREEN_TARGET,
  offscreenResponseSchema,
  type OffscreenRequest,
  type OffscreenResponse,
} from '../../shared/offscreenMessages';
import type { HtmlParser } from './realWeb';

const OFFSCREEN_PATH = 'src/offscreen/index.html';

let creating: Promise<void> | undefined;
const alreadyExists = (error: unknown) =>
  error instanceof Error && /single offscreen document|already exists/i.test(error.message);

// The offscreen document may have been closed by the browser; it is created
// again when needed. Concurrent callers share one creation.
async function ensureDocument(): Promise<void> {
  const contexts = await chrome.runtime.getContexts({
    contextTypes: [chrome.runtime.ContextType.OFFSCREEN_DOCUMENT],
  });
  if (contexts.length > 0) return;
  creating ??= chrome.offscreen
    .createDocument({
      url: OFFSCREEN_PATH,
      reasons: [chrome.offscreen.Reason.DOM_PARSER],
      justification: 'Parse fetched pages and search results with DOMParser and Readability.',
    })
    // Another caller may have created it between our check and the call.
    .catch((error: unknown) => {
      if (!alreadyExists(error)) throw error;
    })
    .finally(() => {
      creating = undefined;
    });
  await creating;
}

async function ask<T extends OffscreenResponse['type']>(
  request: OffscreenRequest,
  type: T,
): Promise<Extract<OffscreenResponse, { type: T }>> {
  await ensureDocument();
  const response = offscreenResponseSchema.parse(await chrome.runtime.sendMessage(request));
  if (response.type !== type) throw new Error(`Unexpected offscreen reply ${response.type}`);
  return response as Extract<OffscreenResponse, { type: T }>;
}

export const offscreenParser: HtmlParser = {
  async parseSearch(html) {
    const { results, challenged } = await ask(
      { target: OFFSCREEN_TARGET, type: 'parseSearch', html },
      'search',
    );
    return { results, challenged };
  },
  async extractPage(html, url) {
    return (await ask({ target: OFFSCREEN_TARGET, type: 'extractPage', html, url }, 'page')).page;
  },
};
