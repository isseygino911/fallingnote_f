import type { Key, NotesFile, SongMeta } from './shared/types.ts';

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`/api${path}`, init);
  if (!res.ok) {
    const body: { error?: string } | null = await res.json().catch(() => null);
    throw new Error(body?.error ?? `Request failed (${res.status})`);
  }
  return res.status === 204 ? (undefined as T) : res.json();
}

function json(method: string, body: unknown): RequestInit {
  return { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) };
}

export const listSongs = () => request<SongMeta[]>('/songs');
export const getSong = (id: string) => request<SongMeta>(`/songs/${id}`);
export const getNotes = (id: string) => request<NotesFile>(`/songs/${id}/notes`);
export const audioUrl = (id: string) => `/api/songs/${id}/audio`;

export const addSongFromUrl = (url: string) => request<SongMeta>('/songs', json('POST', { url }));

export function addSongFromFile(file: File) {
  const body = new FormData();
  body.append('file', file);
  return request<SongMeta>('/songs', { method: 'POST', body });
}

/** `keyOverride: null` and `transpose: 0` clear the saved value. */
export const updateSong = (
  id: string,
  patch: { title?: string; keyOverride?: Key | null; transpose?: number },
) =>
  request<SongMeta>(`/songs/${id}`, json('PATCH', patch));

export const deleteSong = (id: string) => request<void>(`/songs/${id}`, { method: 'DELETE' });
