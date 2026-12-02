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
  if (request.type === 'parseSearch') {
    response = { type: 'search', ...parseSearchResults(request.html) };
  } else {
    response = { type: 'page', page: extractPage(request.html, request.url) };
  }
  sendResponse(response);
  return false;
});
