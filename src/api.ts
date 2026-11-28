import type { Anchor } from './timemap.ts';

export interface SheetStatus {
  status: 'missing' | 'queued' | 'processing' | 'ready' | 'failed';
  /** only promised once the score is ready */
  title?: string;
  error?: string;
}

export class HttpError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

const sheetUrl = (id: string, suffix = '') => `/api/sheets/${encodeURIComponent(id)}${suffix}`;
export const audioUrl = (id: string) => sheetUrl(id, '/audio');

async function request(url: string, init: RequestInit = {}): Promise<Response> {
  const res = await fetch(url, init);
  if (!res.ok) {
    const body: { error?: string } | null = await res.json().catch(() => null);
    throw new HttpError(res.status, body?.error ?? `Request failed (${res.status})`);
  }
  return res;
}

const json = <T>(res: Response): Promise<T> => res.json();

/** Starts the score unless it is already made or on its way. Safe to repeat. */
export const startSheet = (id: string) => request(sheetUrl(id), { method: 'POST' }).then(json<SheetStatus>);
export const getSheet = (id: string) => request(sheetUrl(id)).then(json<SheetStatus>);
export const deleteSheet = (id: string) => request(sheetUrl(id), { method: 'DELETE' });
export const getScore = (id: string) => request(sheetUrl(id, '/score')).then((res) => res.text());
export const getTimemap = (id: string) => request(sheetUrl(id, '/timemap')).then(json<Anchor[]>);

/** Turns a sheet the browser cannot read (MIDI, MXL, a PDF or a picture) into MusicXML. Slow for a scan. */
export const convertFile = (file: Blob, name: string, signal: AbortSignal) =>
  request(`/api/convert?name=${encodeURIComponent(name)}`, { method: 'POST', body: file, signal })
    .then((res) => res.text())
    .catch((reason: Error) => {
      if (reason instanceof HttpError && reason.status === 413) throw new Error('The file is too large (50 MB at most).');
      throw reason;
    });
