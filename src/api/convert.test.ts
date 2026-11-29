/*
 * convertFile reads the NDJSON answer of POST /api/convert: `{"progress": n}` lines, then one final
 * `{"musicXml": "..."}` or `{"error": "...", "status": n}` line. fetch is faked with a streamed Response;
 * a request that fails before streaming (400, 413) is still a plain HTTP error.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { convertFile } from './convert.ts';

const MUSICXML = '<score-partwise><!-- é --></score-partwise>';
const FILE = new Blob(['bytes']);

/** A 200 NDJSON response whose body arrives in the given chunks, which may cut a line anywhere. */
function ndjson(...chunks: string[]): Response {
  const encoder = new TextEncoder();
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const chunk of chunks) controller.enqueue(encoder.encode(chunk));
      controller.close();
    },
  });
  return new Response(body, { status: 200, headers: { 'content-type': 'application/x-ndjson' } });
}

const lines = (...objects: object[]) => objects.map((o) => `${JSON.stringify(o)}\n`);

function fakeFetch(response: Response) {
  const fetchMock = vi.fn().mockResolvedValue(response);
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

function convert(onProgress: (fraction: number) => void = () => {}, signal = new AbortController().signal) {
  return convertFile(FILE, 'song.pdf', signal, onProgress);
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('convertFile', () => {
  it('posts the file to /api/convert with its encoded name and the signal', async () => {
    const fetchMock = fakeFetch(ndjson(...lines({ musicXml: MUSICXML })));
    const signal = new AbortController().signal;

    await convertFile(FILE, 'my song é.pdf', signal, () => {});

    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe('/api/convert?name=my%20song%20%C3%A9.pdf');
    expect(init.method).toBe('POST');
    expect(init.body).toBe(FILE);
    expect(init.signal).toBe(signal);
  });

  it('calls onProgress for each progress line, in order, and resolves with the MusicXML', async () => {
    fakeFetch(ndjson(...lines({ progress: 0.1 }, { progress: 0.5 }, { progress: 1 }, { musicXml: MUSICXML })));
    const onProgress = vi.fn();

    const xml = await convert(onProgress);

    expect(xml).toBe(MUSICXML);
    expect(onProgress.mock.calls.map(([fraction]) => fraction)).toEqual([0.1, 0.5, 1]);
  });

  it('resolves with the MusicXML when no progress was reported', async () => {
    fakeFetch(ndjson(...lines({ musicXml: MUSICXML })));
    const onProgress = vi.fn();

    expect(await convert(onProgress)).toBe(MUSICXML);
    expect(onProgress).not.toHaveBeenCalled();
  });

  it('reads lines that arrive split across chunks, including inside a multi-byte character', async () => {
    const all = lines({ progress: 0.25 }, { musicXml: MUSICXML }).join('');
    const cut = all.indexOf('é');
    fakeFetch(ndjson(all.slice(0, 5), all.slice(5, cut), all.slice(cut)));
    const onProgress = vi.fn();

    expect(await convert(onProgress)).toBe(MUSICXML);
    expect(onProgress).toHaveBeenCalledExactlyOnceWith(0.25);
  });

  it('calls onProgress before the stream has ended', async () => {
    const encoder = new TextEncoder();
    let finish = () => {};
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(encoder.encode(lines({ progress: 0.4 })[0]));
        finish = () => {
          controller.enqueue(encoder.encode(lines({ musicXml: MUSICXML })[0]));
          controller.close();
        };
      },
    });
    fakeFetch(new Response(body, { status: 200 }));
    const onProgress = vi.fn();

    const result = convert(onProgress);
    await vi.waitFor(() => expect(onProgress).toHaveBeenCalledWith(0.4));
    finish();

    expect(await result).toBe(MUSICXML);
  });

  it('rejects with the message of the stream error line', async () => {
    fakeFetch(ndjson(...lines({ progress: 0.3 }, { error: 'no music was recognised', status: 422 })));
    const onProgress = vi.fn();

    await expect(convert(onProgress)).rejects.toThrow('no music was recognised');
    expect(onProgress).toHaveBeenCalledExactlyOnceWith(0.3);
  });

  it('rejects with an Error for a 500 error line', async () => {
    fakeFetch(ndjson(...lines({ error: 'Audiveris crashed', status: 500 })));

    const failure = await convert().catch((reason: unknown) => reason);

    expect(failure).toBeInstanceOf(Error);
    expect((failure as Error).message).toBe('Audiveris crashed');
  });

  it('rejects with "The file is too large (50 MB at most)." on a 413', async () => {
    fakeFetch(new Response(JSON.stringify({ error: 'request entity too large' }), { status: 413 }));

    await expect(convert()).rejects.toThrow('The file is too large (50 MB at most).');
  });

  it('rejects with the error of a 400 answered before streaming', async () => {
    fakeFetch(new Response(JSON.stringify({ error: 'unsupported file type' }), { status: 400 }));

    await expect(convert()).rejects.toThrow('unsupported file type');
  });

  it('rejects when fetch rejects, for instance when the signal aborts', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new DOMException('aborted', 'AbortError')));

    await expect(convert()).rejects.toMatchObject({ name: 'AbortError' });
  });
});
