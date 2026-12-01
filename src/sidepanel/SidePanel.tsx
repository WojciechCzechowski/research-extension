import { sendCommand } from '../shared/commands';
import { isPingState, PING_STATE_KEY } from '../shared/pingState';
import { useStoredValue } from '../shared/useStoredValue';

// Skeleton panel: sends a one-way `ping` and shows what the service worker stored.
export function SidePanel() {
  const pingState = useStoredValue(PING_STATE_KEY, isPingState);

  return (
    <main>
      <h1>Deep Research</h1>
      <button type="button" onClick={() => sendCommand({ type: 'ping' })}>
        Ping service worker
      </button>
      <p role="status">
        {pingState
          ? `Pings stored: ${pingState.count} (last at ${new Date(pingState.lastPingAt).toLocaleTimeString()})`
          : 'No pings stored yet'}
      </p>
    </main>
  );
}
