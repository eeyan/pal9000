import { describe, expect, it, vi } from 'vitest';
import { countVisit } from '../../src/assets/js/count.js';

const settings = { to: 'https://counter.example/api/send', site: 'abc', on: 'https://pal.example' };
const visit = (options = {}) => {
  const send = vi.fn(async () => {});
  countVisit({ settings, here: new URL('https://pal.example/week-3/?question=w03-q01#CODE-1234'), browser: {}, send, ...options });
  return send.mock.calls;
};

describe('a visit', () => {
  it('is counted by the page alone: not what follows it, not the student, not the device', () => {
    const [[to, request]] = visit();
    expect(to).toBe(settings.to);
    expect(JSON.parse(request.body)).toEqual({ type: 'event', payload: { website: 'abc', hostname: 'pal.example', url: '/week-3/' } });
    expect(request.credentials).toBe('omit');
  });

  it('is not counted when the browser asks sites not to track', () => {
    expect(visit({ browser: { doNotTrack: '1' } })).toEqual([]);
    expect(visit({ browser: { globalPrivacyControl: true } })).toEqual([]);
  });

  it('is counted only at the site\'s own address, and only on pages that say so', () => {
    expect(visit({ here: new URL('http://localhost:8080/') })).toEqual([]);
    expect(visit({ here: new URL('https://deploy-preview-4--pal.example/') })).toEqual([]);
    expect(visit({ settings: undefined })).toEqual([]);
  });

  it('that can\'t be counted disturbs nothing', async () => {
    const send = vi.fn(() => Promise.reject(new TypeError('blocked')));
    expect(() => visit({ send })).not.toThrow();
    await Promise.resolve();
  });
});
