import { afterEach, describe, expect, it, vi } from 'vitest';
import { canSavePasskey, canUsePasskey, readPasskey, savePasskey } from '../../src/assets/js/passkey.js';

const KEY = '7F3K9QXM2B4D6F8HJKMN';
const [BACKED_UP, NOT_BACKED_UP] = [0x1d, 0x05];

// A device that keeps passkeys, as far as passkey.js can see.
function device({ flags = BACKED_UP, fails = null, available = async () => true } = {}) {
  const passkeys = [];
  const asked = [];
  const act = (fn) => async ({ publicKey }) => {
    asked.push(publicKey);
    if (fails) throw Object.assign(new Error(fails), { name: fails });
    return fn(publicKey);
  };
  vi.stubGlobal('location', { hostname: 'pal9000.example' });
  vi.stubGlobal('PublicKeyCredential', { isUserVerifyingPlatformAuthenticatorAvailable: available });
  vi.stubGlobal('navigator', {
    credentials: {
      create: act(({ user }) => {
        passkeys.push(user);
        const data = new Uint8Array(40);
        data[32] = flags;
        return { response: { getAuthenticatorData: () => data.buffer } };
      }),
      get: act(() => ({ response: { userHandle: passkeys.at(-1)?.id.buffer ?? null } })),
    },
  });
  return { passkeys, asked };
}
afterEach(() => vi.unstubAllGlobals());

describe('the recovery key as a passkey', () => {
  it('comes back as it was saved', async () => {
    device();
    expect(await savePasskey(KEY)).toBe('saved');
    expect(await readPasskey()).toEqual({ key: KEY });
  });

  it('is locked behind a face, a finger or a screen lock, both ways', async () => {
    const { asked } = device();
    await savePasskey(KEY);
    await readPasskey();
    expect(asked[0].authenticatorSelection.userVerification).toBe('required');
    expect(asked[1].userVerification).toBe('required');
  });

  it('can be found by a device that knows nothing yet', async () => {
    const { asked } = device();
    await savePasskey(KEY);
    await readPasskey();
    expect(asked[0].authenticatorSelection.residentKey).toBe('required');
    expect(asked[1]).not.toHaveProperty('allowCredentials');
  });

  it('shows in the device\'s own list what it is and from when, and not the key', async () => {
    const { passkeys } = device();
    await savePasskey(KEY, new Date(2027, 1, 3).getTime());
    for (const name of [passkeys[0].name, passkeys[0].displayName]) {
      expect(name).toMatch(/^PAL 9000 progress, .*, saved February 3/);
      expect(name).not.toContain(KEY);
    }
  });

  it('is not called saved if it would be lost with the device', async () => {
    device({ flags: NOT_BACKED_UP });
    expect(await savePasskey(KEY)).toBe('here');
  });

  it('says whether the student changed their mind or it didn\'t work', async () => {
    device({ fails: 'NotAllowedError' });
    expect([await savePasskey(KEY), await readPasskey()]).toEqual(['canceled', { error: 'canceled' }]);
    device({ fails: 'SecurityError' });
    expect([await savePasskey(KEY), await readPasskey()]).toEqual(['failed', { error: 'failed' }]);
  });

  it('is never mistaken for a passkey that holds something else', async () => {
    const { passkeys } = device();
    passkeys.push({ id: new TextEncoder().encode('someone@example.org') });
    expect(await readPasskey()).toEqual({ error: 'no-key' });
    passkeys.length = 0;
    expect(await readPasskey()).toEqual({ error: 'no-key' });
  });

  it('is not offered where the device or the browser can\'t', async () => {
    device({ available: async () => false });
    expect(await canSavePasskey()).toBe(false);
    device({ available: () => { throw new Error('not here'); } });
    expect(await canSavePasskey()).toBe(false);
    vi.unstubAllGlobals();
    expect([await canSavePasskey(), canUsePasskey()]).toEqual([false, false]);
  });
});
