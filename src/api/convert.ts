import { HttpError, request } from './base.ts';

/** Turns a sheet the browser cannot read (MIDI, MXL, a PDF or a picture) into MusicXML. Slow for a scan. */
export const convertFile = (file: Blob, name: string, signal: AbortSignal) =>
  request(`/api/convert?name=${encodeURIComponent(name)}`, { method: 'POST', body: file, signal })
    .then((res) => res.text())
    .catch((reason: Error) => {
      if (reason instanceof HttpError && reason.status === 413) throw new Error('The file is too large (50 MB at most).');
      throw reason;
    });
