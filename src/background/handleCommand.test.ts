import { describe, expect, it } from 'vitest';
import { PING_STATE_KEY } from '../shared/pingState';
import { installFakeChrome } from '../test/fakeChrome';
import { handleCommand } from './handleCommand';

describe('handleCommand', () => {
  it('counts each ping in storage with the time it arrived', async () => {
    const { storage } = installFakeChrome();

    await handleCommand({ type: 'ping' }, storage, () => 1000);
    await handleCommand({ type: 'ping' }, storage, () => 2000);

    expect(await storage.get(PING_STATE_KEY)).toEqual({
      [PING_STATE_KEY]: { count: 2, lastPingAt: 2000 },
    });
  });

  it('starts counting again when the stored value is not valid', async () => {
    const { storage } = installFakeChrome();
    await storage.set({ [PING_STATE_KEY]: 'corrupt' });

    await handleCommand({ type: 'ping' }, storage, () => 1000);

    expect(await storage.get(PING_STATE_KEY)).toEqual({
      [PING_STATE_KEY]: { count: 1, lastPingAt: 1000 },
    });
  });
});
