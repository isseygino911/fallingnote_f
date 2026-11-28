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
