/** Audiveris reads a PDF at this resolution, so a page of pixels / 300 inches gives back the picture's own pixels. */
const DPI = 300;

const JPEG_QUALITY = 0.92;

/**
 * Draws a picture on a canvas so the browser applies its rotation, and returns it in its own
 * format: a photo as JPEG, which keeps several pages under the backend's size limit, anything
 * else as lossless PNG.
 */
async function pixelsOf(file: File): Promise<{ width: number; height: number; data: string; format: 'JPEG' | 'PNG' }> {
  const bitmap = await createImageBitmap(file);
  try {
    const canvas = document.createElement('canvas');
    canvas.width = bitmap.width;
    canvas.height = bitmap.height;
    canvas.getContext('2d')!.drawImage(bitmap, 0, 0);
    const jpeg = file.type === 'image/jpeg';
    return {
      width: bitmap.width,
      height: bitmap.height,
      data: jpeg ? canvas.toDataURL('image/jpeg', JPEG_QUALITY) : canvas.toDataURL('image/png'),
      format: jpeg ? 'JPEG' : 'PNG',
    };
  } finally {
    bitmap.close();
  }
}

/**
 * One PDF with each picture on a page of its own, in order. Every page is as large as its picture
 * at 300 dpi and the picture fills it: scaling would make the notes harder for Audiveris to read.
 */
export async function picturesToPdf(files: File[]): Promise<Blob> {
  const { jsPDF } = await import('jspdf');
  let pdf: InstanceType<typeof jsPDF> | undefined;
  for (const file of files) {
    const { width, height, data, format: type } = await pixelsOf(file);
    const format: [number, number] = [width / DPI, height / DPI];
    const orientation = width > height ? 'landscape' : 'portrait';
    if (pdf) pdf.addPage(format, orientation);
    else pdf = new jsPDF({ unit: 'in', format, orientation });
    pdf.addImage(data, type, 0, 0, format[0], format[1]);
  }
  return pdf!.output('blob');
}
