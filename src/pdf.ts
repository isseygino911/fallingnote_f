import type { VerovioToolkit } from 'verovio/esm';
import type { ScoreOptions } from './verovio.ts';
import { openScore } from './verovio.ts';

/** A4 in millimetres. Verovio measures a page in tenths of one. */
const PAGE = { width: 210, height: 297 };
/** Print resolution: pixels per millimetre at 300 dpi. */
const PIXELS_PER_MM = 300 / 25.4;
const JPEG_QUALITY = 0.92;

/**
 * Lays the score out on A4 pages and saves it as `<title>.pdf`. It gets a toolkit of its own, so
 * the pages on screen keep their layout. Each page goes in as a picture drawn by the browser: the
 * fonts a PDF library has cannot write every title, nor the note in a tempo mark. The PDF library
 * is downloaded on first use. `options` are more Verovio options, such as `transpose`.
 */
export async function downloadPdf(
  createToolkit: () => VerovioToolkit,
  musicXml: string,
  title: string,
  options: ScoreOptions = {},
): Promise<void> {
  const { jsPDF } = await import('jspdf');
  const toolkit = openScore(createToolkit, musicXml, {
    pageWidth: PAGE.width * 10,
    pageHeight: PAGE.height * 10,
    footer: 'none',
    ...options,
  });
  try {
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(PAGE.width * PIXELS_PER_MM);
    canvas.height = Math.round(PAGE.height * PIXELS_PER_MM);
    const context = canvas.getContext('2d')!;
    const pdf = new jsPDF({ unit: 'mm', format: [PAGE.width, PAGE.height] });
    for (let page = 1; page <= toolkit.getPageCount(); page++) {
      const image = new Image();
      image.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(toolkit.renderToSVG(page))}`;
      await image.decode();
      context.fillStyle = '#fff';
      context.fillRect(0, 0, canvas.width, canvas.height);
      context.drawImage(image, 0, 0, canvas.width, canvas.height);
      if (page > 1) pdf.addPage();
      pdf.addImage(canvas.toDataURL('image/jpeg', JPEG_QUALITY), 'JPEG', 0, 0, PAGE.width, PAGE.height);
    }
    pdf.save(`${title}.pdf`);
  } finally {
    toolkit.destroy();
  }
}
