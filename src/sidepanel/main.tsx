import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { SidePanel } from './SidePanel';
import './panel.css';

// Tells the service worker the panel is open, so it shows no notification.
// Chrome disconnects the port when the service worker stops; connect again.
function keepPresenceConnection() {
  const port = chrome.runtime.connect({ name: 'sidepanel' });
  port.onDisconnect.addListener(() => setTimeout(keepPresenceConnection, 1000));
}
keepPresenceConnection();

const root = document.getElementById('root');
if (!root) throw new Error('Side panel root element is missing');

createRoot(root).render(
  <StrictMode>
    <SidePanel />
  </StrictMode>,
);
