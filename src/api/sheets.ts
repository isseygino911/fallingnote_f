import type { Anchor } from '../sheet/timemap.ts';
import { request, requestJson } from './base.ts';

export interface SheetStatus {
  status: 'missing' | 'queued' | 'processing' | 'ready' | 'failed';
  /** fraction of the score made so far, 0–1; set while it is being made */
  progress?: number;
  /** only promised once the score is ready */
  title?: string;
  error?: string;
}

const sheetPath = (id: string, suffix = '') => `/api/sheets/${encodeURIComponent(id)}${suffix}`;

/** Starts the score unless it is already made or on its way. Safe to repeat. */
export const startSheet = (id: string) => requestJson<SheetStatus>(sheetPath(id), { method: 'POST' });
export const getSheet = (id: string) => requestJson<SheetStatus>(sheetPath(id));
export const deleteSheet = (id: string) => request(sheetPath(id), { method: 'DELETE' });
export const getScore = (id: string) => request(sheetPath(id, '/score')).then((res) => res.text());
export const getTimemap = (id: string) => requestJson<Anchor[]>(sheetPath(id, '/timemap'));
