import { describe, expect, it } from 'vitest';
import { codeIn, connectLink, grouped, keyMessage, spelled, why } from '../../src/assets/js/codes.js';
import { foldTyped } from '../../server/crypto.js';

const CODE = '7KQ4M2XP';
const KEY = '7KQ4M2XP9RTA3CDEFGHJ';
const SITE = 'https://pal.example';

describe('a code someone enters', () => {
  it.each([
    ['as shown', '7KQ4-M2XP'],
    ['in small letters with spaces', ' 7kq4 m2xp '],
    ['with the dash a phone makes of it', '7KQ4–M2XP'],
    ['as the link', connectLink(CODE, SITE)],
  ])('is found %s', (_, typed) => expect(codeIn(typed)).toEqual({ code: CODE, kind: 'code' }));

  it.each([
    ['in its groups', grouped(KEY)],
    ['without them', KEY.toLowerCase()],
    ['in the whole message it was sent in', keyMessage(KEY, SITE)],
    ['in that message on one line, as a text box pastes it', keyMessage(KEY, SITE).replace('\n', '')],
    ['in the first line of it', keyMessage(KEY, SITE).split('\n')[0]],
    ['in the middle of a mail', `Fwd: my key\n> PAL 9000 recovery key, Spring 2027: ${grouped(KEY)}\n> sent from my phone`],
  ])('is found when it is a recovery key %s', (_, typed) => expect(codeIn(typed)).toEqual({ code: KEY, kind: 'key' }));

  it('with a character missing or too many is known for what it is not', () => {
    expect(codeIn('7KQ4-M2X')).toEqual({ code: '7KQ4M2X', kind: null });
    expect(codeIn(`${grouped(KEY)}Z`).kind).toBe(null);
    expect(codeIn('')).toEqual({ code: '', kind: null });
  });

  it('that has look-alike letters in it still reaches the server as it was meant', () => {
    expect(foldTyped(codeIn('ilo0-1l0o').code)).toBe('11001100');
  });
});

it('a key in a message says what it is, for which semester, and what to do with it', () => {
  const text = keyMessage(KEY, SITE);
  expect(text).toMatch(/^PAL 9000 recovery key, \w+ \d{4}: 7KQ4-M2XP-9RTA-3CDE-FGHJ\n/);
  expect(text).toContain(`Open ${SITE}/connect/`);
  expect(text).toContain(`${SITE}/connect/#${KEY}`);
  expect(spelled(CODE)).toBe('7 K Q 4, M 2 X P');
});

it('what went wrong is always said in words, never as a code', () => {
  for (const error of ['offline', 'unreachable', 'wrong-code', 'busy', 'failed', 'something-new', undefined]) {
    expect(why({ error })).toMatch(/^[A-Z][^_{}]*\.$/);
  }
  expect(why({ error: 'too-many', retryAfter: 61 })).toContain('in 2 minutes');
});
