import { HttpError, request } from './base.ts';

/** One line of the answer: how far the work is, then the sheet or why there is none. */
type Message = { progress: number } | { musicXml: string } | { error: string; status: number };

/** The lines of a stream of text, each as soon as it is complete. */
async function* linesOf(body: ReadableStream<Uint8Array>): AsyncGenerator<string> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let rest = '';
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      // streamed: a chunk may end in the middle of a character
      const lines = (rest + decoder.decode(value, { stream: true })).split('\n');
      rest = lines.pop()!;
      yield* lines;
    }
    yield rest;
  } finally {
    // whoever stops reading early, by returning or throwing, lets go of the connection
    reader.cancel().catch(() => {});
  }
}

/**
 * Turns a sheet the browser cannot read (MIDI, MXL, a PDF or a picture) into MusicXML. Slow for a scan,
 * so the backend reports the fraction done, 0–1, to `onProgress` as it goes.
 */
export async function convertFile(
  file: Blob,
  name: string,
  signal: AbortSignal,
  onProgress: (fraction: number) => void,
): Promise<string> {
  const res = await request(`/api/convert?name=${encodeURIComponent(name)}`, {
    method: 'POST',
    body: file,
    signal,
  }).catch((reason: Error) => {
    if (reason instanceof HttpError && reason.status === 413) throw new Error('The file is too large (50 MB at most).');
    throw reason;
  });
  for await (const line of linesOf(res.body!)) {
    if (!line) continue;
    const message: Message = JSON.parse(line);
    if ('progress' in message) onProgress(message.progress);
    // a failure after the first line: the 200 was already sent, so it comes in the stream
    else if ('error' in message) throw new HttpError(message.status, message.error);
    else return message.musicXml;
  }
  throw new Error('The connection closed before the sheet was read.');
}
