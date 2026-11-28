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
export const scoreUrl = (id: string) => sheetUrl(id, '/score');
export const audioUrl = (id: string) => sheetUrl(id, '/audio');

async function request(url: string, method = 'GET'): Promise<Response> {
  const res = await fetch(url, { method });
  if (!res.ok) {
    const body: { error?: string } | null = await res.json().catch(() => null);
    throw new HttpError(res.status, body?.error ?? `Request failed (${res.status})`);
  }
  return res;
}

const json = <T>(res: Response): Promise<T> => res.json();

/** Starts the score unless it is already made or on its way. Safe to repeat. */
export const startSheet = (id: string) => request(sheetUrl(id), 'POST').then(json<SheetStatus>);
export const getSheet = (id: string) => request(sheetUrl(id)).then(json<SheetStatus>);
export const deleteSheet = (id: string) => request(sheetUrl(id), 'DELETE');
export const getScore = (id: string) => request(scoreUrl(id)).then((res) => res.text());
export const getTimemap = (id: string) => request(sheetUrl(id, '/timemap')).then(json<Anchor[]>);
