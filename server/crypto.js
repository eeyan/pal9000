// What the API needs from cryptography, on Web Crypto.
//
// Every record is sealed with its own random key, and that key is never stored
// as it is: only wrapped, once for each thing that may open the record (a
// device's session, a pairing code, the recovery key). Those exist on the
// student's side and reach the server only inside a request.
//
// There is deliberately no master key. Nobody who gets hold of the storage can
// read a record, and there is no secret in the settings whose loss or change
// would lock a whole class out of its progress.

const enc = new TextEncoder();
const dec = new TextDecoder();
const ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ'; // Crockford base32: no I, L, O, U

function toB64(bytes) {
  let bin = '';
  for (let i = 0; i < bytes.length; i += 8192) bin += String.fromCharCode(...bytes.subarray(i, i + 8192));
  return btoa(bin);
}
const fromB64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
const urlSafe = (s) => s.replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
const random = (n) => crypto.getRandomValues(new Uint8Array(n));

export const randomId = (bytes = 16) => urlSafe(toB64(random(bytes)));
export const newKey = () => toB64(random(32));

// A code to be read off one screen and typed into another.
export const randomCode = (length) => [...random(length)].map((b) => ALPHABET[b % 32]).join('');

// What someone typed → the code as issued: case, spaces and dashes don't
// matter, and the letters Crockford leaves out read as the digits they look like.
export function foldTyped(code) {
  return String(code ?? '').toUpperCase().replace(/O/g, '0').replace(/[IL]/g, '1').replace(/[^0-9A-Z]/g, '');
}

// `label` says what a sealed value is and whose. The wrong label doesn't open
// it, so values can't be moved around in storage and still be believed.
export async function seal(key, value, label) {
  const box = await crypto.subtle.importKey('raw', fromB64(key), 'AES-GCM', false, ['encrypt']);
  const iv = random(12);
  const out = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: enc.encode(label) }, box, enc.encode(JSON.stringify(value))));
  const all = new Uint8Array(12 + out.length);
  all.set(iv);
  all.set(out, 12);
  return toB64(all);
}

export async function open(key, sealed, label) {
  const box = await crypto.subtle.importKey('raw', fromB64(key), 'AES-GCM', false, ['decrypt']);
  const all = fromB64(sealed);
  const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: all.subarray(0, 12), additionalData: enc.encode(label) }, box, all.subarray(12));
  return JSON.parse(dec.decode(plain));
}

// Something a student holds → { tag, key }: a fingerprint to look it up by, and
// a key that wraps the record's key for it. Neither gives away the other, or
// the thing itself.
async function derive(kind, secret, params) {
  const base = await crypto.subtle.importKey('raw', enc.encode(secret), params.name, false, ['deriveBits']);
  const bits = new Uint8Array(await crypto.subtle.deriveBits({ hash: 'SHA-256', salt: enc.encode(`pal9000 ${kind}`), ...params }, base, 448));
  return { tag: urlSafe(toB64(bits.subarray(0, 24))), key: toB64(bits.subarray(24)) };
}

// What a recovery key is called: enough to tell it from another, and no help in guessing it.
export const nameOf = (tag) => [...fromB64(tag.replaceAll('-', '+').replaceAll('_', '/'))].slice(0, 6).map((b) => b.toString(16).padStart(2, '0')).join('');

// A session token is 256 random bits: no guessing that, so no need to be slow.
export const fromToken = (token) => derive('session', token, { name: 'HKDF', info: new Uint8Array() });
// A code is short enough to type, so each guess is made expensive.
export const fromCode = (kind, code, rounds) => derive(kind, code, { name: 'PBKDF2', iterations: rounds });

export async function sameSecret(a, b) {
  const hash = async (x) => new Uint8Array(await crypto.subtle.digest('SHA-256', enc.encode(String(x))));
  const [x, y] = [await hash(a), await hash(b)];
  return x.reduce((diff, byte, i) => diff | (byte ^ y[i]), 0) === 0;
}
