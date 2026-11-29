import type { Key, NotesFile, SongMeta } from '../shared/types.ts';
import { apiUrl, request, requestJson } from './base.ts';

const songPath = (id: string, suffix = '') => `/api/songs/${encodeURIComponent(id)}${suffix}`;

function json(method: string, body: unknown): RequestInit {
  return { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) };
}

export const listSongs = () => requestJson<SongMeta[]>('/api/songs');
export const getSong = (id: string) => requestJson<SongMeta>(songPath(id));
export const getNotes = (id: string) => requestJson<NotesFile>(songPath(id, '/notes'));
export const audioUrl = (id: string) => apiUrl(songPath(id, '/audio'));

export const addSongFromUrl = (url: string) => requestJson<SongMeta>('/api/songs', json('POST', { url }));

export function addSongFromFile(file: File) {
  const body = new FormData();
  body.append('file', file);
  return requestJson<SongMeta>('/api/songs', { method: 'POST', body });
}

/** `keyOverride: null` and `transpose: 0` clear the saved value. */
export const updateSong = (
  id: string,
  patch: { title?: string; keyOverride?: Key | null; transpose?: number },
) => requestJson<SongMeta>(songPath(id), json('PATCH', patch));

export const deleteSong = (id: string) => request(songPath(id), { method: 'DELETE' });
