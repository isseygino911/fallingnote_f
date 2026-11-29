import type { Key } from '../shared/types.ts';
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

/** A song's score that is made, as the list of sheets shows it. */
export interface SheetSummary {
  songId: string;
  /** the song's title */
  title: string;
  /** the song's saved transpose, in semitones */
  transpose: number;
  /** the song's key, once it is known */
  key?: Key;
  /** ISO timestamp */
  madeAt: string;
}

const sheetPath = (id: string, suffix = '') => `/api/sheets/${encodeURIComponent(id)}${suffix}`;

/** The scores that are made, newest first. */
export const listSheets = () => requestJson<SheetSummary[]>('/api/sheets');
/** Starts the score unless it is already made or on its way. Safe to repeat. */
export const startSheet = (id: string) => requestJson<SheetStatus>(sheetPath(id), { method: 'POST' });
export const getSheet = (id: string) => requestJson<SheetStatus>(sheetPath(id));
export const deleteSheet = (id: string) => request(sheetPath(id), { method: 'DELETE' });
export const getScore = (id: string) => request(sheetPath(id, '/score')).then((res) => res.text());
export const getTimemap = (id: string) => requestJson<Anchor[]>(sheetPath(id, '/timemap'));
