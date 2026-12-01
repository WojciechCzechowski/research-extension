import { isCommand } from '../shared/commands';
import { handleCommand } from './handleCommand';

// Open the side panel when the toolbar button is clicked.
chrome.runtime.onInstalled.addListener(() => {
  chrome.sidePanel
    .setPanelBehavior({ openPanelOnActionClick: true })
    .catch((error: unknown) => console.error('Could not set side panel behaviour', error));
});

// Listeners must be registered synchronously at the top level so Chrome
// delivers messages that wake a stopped service worker.
chrome.runtime.onMessage.addListener((message: unknown) => {
  if (!isCommand(message)) return;
  handleCommand(message, chrome.storage.local).catch((error: unknown) =>
    console.error('Command failed', message, error),
  );
  // No sendResponse: commands are one-way.
});
