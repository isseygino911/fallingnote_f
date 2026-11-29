import type { VerovioToolkit } from 'verovio/esm';
import type { ScoreOptions } from '../sheet/verovio.ts';
import { openScore } from '../sheet/verovio.ts';

/**
 * Saves the score as `<title>.mei`. Verovio cannot write MusicXML, but MuseScore 4.2 and later
 * open MEI. It gets a toolkit of its own, like the PDF.
 */
export function downloadMei(
  createToolkit: () => VerovioToolkit,
  musicXml: string,
  title: string,
  options: ScoreOptions = {},
): void {
  const toolkit = openScore(createToolkit, musicXml, options);
  try {
    const url = URL.createObjectURL(new Blob([toolkit.getMEI()], { type: 'application/mei+xml' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = `${title}.mei`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 0);
  } finally {
    toolkit.destroy();
  }
}
