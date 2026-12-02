import { offscreenRequestSchema, type OffscreenResponse } from '../shared/offscreenMessages';
import { extractPage } from './extractPage';
import { parseSearchResults } from './parseSearch';

// Answers the service worker's requests to parse HTML. Messages that are not
// addressed to this document are left for other listeners.
chrome.runtime.onMessage.addListener((message: unknown, _sender, sendResponse) => {
  const parsed = offscreenRequestSchema.safeParse(message);
  if (!parsed.success) return false;
  const request = parsed.data;
  let response: OffscreenResponse;
  try {
    response =
      request.type === 'parseSearch'
        ? { type: 'search', ...parseSearchResults(request.html) }
        : { type: 'page', page: extractPage(request.html, request.url) };
  } catch {
    // Readability can throw on odd markup; answer "nothing readable" rather than not at all.
    response =
      request.type === 'parseSearch'
        ? { type: 'search', results: [], challenged: true }
        : { type: 'page' };
  }
  sendResponse(response);
  return false;
});
