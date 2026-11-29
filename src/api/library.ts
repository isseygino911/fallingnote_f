import type { TransposeSettings } from '../transpose/arrange.ts';
import { json, request, requestJson } from './base.ts';

export type UploadKind = 'pdf' | 'picture' | 'musicxml' | 'mxl' | 'midi';

/** A sheet that was uploaded to be transposed, kept with the settings it was last left at. */
export interface UploadMeta {
  id: string;
  title: string;
  /** the file it came from; a later upload of the same name replaces it */
  fileName: string;
  kind: UploadKind;
  /** ISO timestamp */
  createdAt: string;
  settings: TransposeSettings;
}

const LIBRARY = '/api/library';
const uploadPath = (id: string, suffix = '') => `${LIBRARY}/${encodeURIComponent(id)}${suffix}`;

export const listUploads = () => requestJson<UploadMeta[]>(LIBRARY);
export const getUpload = (id: string) => requestJson<UploadMeta>(uploadPath(id));
/** Keeps the sheet as it was read. Its title is the one in the settings. */
export const saveUpload = (
  upload: { fileName: string; kind: UploadKind; musicXml: string; settings: TransposeSettings },
  signal: AbortSignal,
) => requestJson<UploadMeta>(LIBRARY, { ...json('POST', upload), signal });
export const getUploadScore = (id: string) => request(uploadPath(id, '/score')).then((res) => res.text());
/** A new title goes into the settings too, and a title in new settings becomes the upload's title. */
export const updateUpload = (id: string, patch: { title: string } | { settings: TransposeSettings }) =>
  requestJson<UploadMeta>(uploadPath(id), json('PATCH', patch));
export const deleteUpload = (id: string) => request(uploadPath(id), { method: 'DELETE' });
