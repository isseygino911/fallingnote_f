import type { VerovioToolkit } from 'verovio/esm';

let loading: Promise<() => VerovioToolkit> | undefined;

/**
 * Downloads and starts Verovio once, on first call, and resolves to a function that makes a
 * toolkit. The imports are dynamic so the several-megabyte WASM build stays out of the first paint.
 */
export function loadVerovio(): Promise<() => VerovioToolkit> {
  loading ??= Promise.all([import('verovio/wasm'), import('verovio/esm')])
    .then(async ([wasm, esm]) => {
      const module = await wasm.default();
      return () => new esm.VerovioToolkit(module);
    })
    .catch((reason: unknown) => {
      // a failed download must not be remembered, or Retry could never succeed
      loading = undefined;
      throw reason;
    });
  return loading;
}

/** Verovio options a caller may add to the ones a view sets itself. */
export interface ScoreOptions {
  /** an interval name such as "-P4" or "A1" */
  transpose?: string;
}

/**
 * A toolkit with the score loaded. The options go in first because Verovio reads `transpose` only
 * while loading. The caller destroys the toolkit.
 */
export function openScore(
  createToolkit: () => VerovioToolkit,
  musicXml: string,
  options: object = {},
): VerovioToolkit {
  const toolkit = createToolkit();
  toolkit.setOptions(options);
  if (!toolkit.loadData(musicXml)) {
    toolkit.destroy();
    throw new Error('the MusicXML could not be read');
  }
  return toolkit;
}
