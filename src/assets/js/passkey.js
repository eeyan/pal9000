// A passkey as a safe place for the recovery key.
//
// There is no account here and nobody checks a signature. A passkey carries a few
// bytes of the site's choice, which the device gives back once its owner has
// unlocked it, and those bytes are the recovery key. Phones keep passkeys with the
// owner's Apple or Google account, so it is still there after the phone is lost.
//
// It belongs to the address it was made on: under another one, no browser finds it.

import { TERM } from './term.js';
import { date } from './words.js';

const KEY = /^[0-9A-Z]{20}$/;
const BACKED_UP = 0x10; // a flag in what the device says about a new passkey (WebAuthn, 6.1)

// The browser wants something to sign. Nobody will look at the signature.
const challenge = () => crypto.getRandomValues(new Uint8Array(32));
const problem = (err) => (['NotAllowedError', 'AbortError'].includes(err.name) ? 'canceled' : 'failed');

// Can this device keep one itself, behind a face, a finger or a screen lock?
export async function canSavePasskey() {
  try {
    return await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable();
  } catch {
    return false;
  }
}

export const canUsePasskey = () => 'PublicKeyCredential' in globalThis;

// → 'saved', 'here' if it is on this device only and would be lost with it,
//   'canceled', or 'failed'
export async function savePasskey(key, now = Date.now()) {
  // Shown by the device among the student's other passkeys. It says nothing of who
  // they are. The date tells it from one that holds an older key.
  const name = `PAL 9000 progress, ${TERM.label}, saved ${date(now)}`;
  try {
    const { response } = await navigator.credentials.create({
      publicKey: {
        rp: { id: location.hostname, name: 'PAL 9000' },
        user: { id: new TextEncoder().encode(key), name, displayName: name },
        challenge: challenge(),
        pubKeyCredParams: [-7, -257].map((alg) => ({ type: 'public-key', alg })), // every device can do one of them
        authenticatorSelection: { authenticatorAttachment: 'platform', residentKey: 'required', requireResidentKey: true, userVerification: 'required' },
      },
    });
    const flags = new Uint8Array(response.getAuthenticatorData?.() ?? [])[32];
    return flags & BACKED_UP ? 'saved' : 'here';
  } catch (err) {
    return problem(err);
  }
}

// → { key }, or { error }: 'canceled' (or there is none), 'no-key' if it isn't one of
//   ours, 'failed'
export async function readPasskey() {
  try {
    const { response } = await navigator.credentials.get({ publicKey: { rpId: location.hostname, challenge: challenge(), userVerification: 'required' } });
    const key = new TextDecoder().decode(response.userHandle ?? new Uint8Array());
    return KEY.test(key) ? { key } : { error: 'no-key' };
  } catch (err) {
    return { error: problem(err) };
  }
}
