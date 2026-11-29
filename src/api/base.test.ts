/*
 * Pins decision 5 of backend/docs/plans/merge.md: every request URL is built from API_URL.
 * `apiUrl(path, base = API_URL)` is `base + path`; the base is passed in so both cases run
 * without touching import.meta.env. The default `API_URL` is '' when VITE_API_URL is unset
 * (the test environment sets none).
 */
import { describe, expect, it } from 'vitest';
import { API_URL, apiUrl } from './base.ts';

describe('apiUrl', () => {
  it('is the bare path when the base is empty', () => {
    expect(apiUrl('/api/songs', '')).toBe('/api/songs');
  });

  it('puts a non-empty base in front of the path', () => {
    expect(apiUrl('/api/songs/abc/notes', 'http://api.test:3001')).toBe('http://api.test:3001/api/songs/abc/notes');
  });

  it('keeps the query string of the path', () => {
    expect(apiUrl('/api/convert?name=a%20b.pdf', 'https://api.test')).toBe('https://api.test/api/convert?name=a%20b.pdf');
  });

  it('uses API_URL by default, which is empty without VITE_API_URL', () => {
    expect(API_URL).toBe('');
    expect(apiUrl('/api/songs')).toBe('/api/songs');
  });
});
