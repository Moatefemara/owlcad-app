/**
 * Minimal PDF writer: one page with one JPEG image (DCTDecode), no dependencies.
 * Page size: A4 or A3, landscape or portrait to match the picture.
 */
export async function canvasToPdf(canvas: HTMLCanvasElement, paper: 'A4' | 'A3' = 'A3'): Promise<Blob> {
  const jpegUrl = canvas.toDataURL('image/jpeg', 0.92);
  const jpeg = Uint8Array.from(atob(jpegUrl.split(',')[1]), (c) => c.charCodeAt(0));
  const [pw0, ph0] = paper === 'A3' ? [1190.55, 841.89] : [841.89, 595.28];
  const landscape = canvas.width >= canvas.height;
  const pw = landscape ? pw0 : ph0, ph = landscape ? ph0 : pw0;
  const margin = 18;
  const s = Math.min((pw - 2 * margin) / canvas.width, (ph - 2 * margin) / canvas.height);
  const iw = canvas.width * s, ih = canvas.height * s;
  const ix = (pw - iw) / 2, iy = (ph - ih) / 2;

  const enc = new TextEncoder();
  const parts: Uint8Array[] = [];
  const offsets: number[] = [];
  let len = 0;
  const push = (d: string | Uint8Array) => { const b = typeof d === 'string' ? enc.encode(d) : d; parts.push(b); len += b.length; };
  const obj = (n: number, body: string | (string | Uint8Array)[]) => {
    offsets[n] = len;
    push(`${n} 0 obj\n`);
    if (typeof body === 'string') push(body); else body.forEach(push);
    push('\nendobj\n');
  };
  push('%PDF-1.4\n%\xE2\xE3\xCF\xD3\n');
  obj(1, '<< /Type /Catalog /Pages 2 0 R >>');
  obj(2, '<< /Type /Pages /Kids [3 0 R] /Count 1 >>');
  obj(3, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pw.toFixed(2)} ${ph.toFixed(2)}] /Resources << /XObject << /Im0 4 0 R >> >> /Contents 5 0 R >>`);
  obj(4, [`<< /Type /XObject /Subtype /Image /Width ${canvas.width} /Height ${canvas.height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpeg.length} >>\nstream\n`, jpeg, '\nendstream']);
  const content = `q ${iw.toFixed(2)} 0 0 ${ih.toFixed(2)} ${ix.toFixed(2)} ${iy.toFixed(2)} cm /Im0 Do Q`;
  obj(5, `<< /Length ${content.length} >>\nstream\n${content}\nendstream`);
  obj(6, `<< /Producer (OWLCAD) /Creator (OWLCAD) /CreationDate (D:${new Date().toISOString().replace(/[-:T]/g, '').slice(0, 14)}) >>`);
  const xref = len;
  let x = `xref\n0 7\n0000000000 65535 f \n`;
  for (let i = 1; i <= 6; i++) x += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
  push(x);
  push(`trailer\n<< /Size 7 /Root 1 0 R /Info 6 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
  return new Blob(parts as BlobPart[], { type: 'application/pdf' });
}

/** Adds a slim title strip under the picture: file name, date, OWLCAD. */
export function withTitleStrip(src: HTMLCanvasElement, title: string, light: boolean): HTMLCanvasElement {
  const strip = Math.round(Math.max(36, src.height * 0.045));
  const c = document.createElement('canvas');
  c.width = src.width;
  c.height = src.height + strip;
  const x = c.getContext('2d')!;
  x.drawImage(src, 0, 0);
  x.fillStyle = light ? '#ECEDEF' : '#1F2124';
  x.fillRect(0, src.height, c.width, strip);
  x.fillStyle = light ? '#1F2124' : '#C9CDD2';
  x.font = `600 ${Math.round(strip * 0.42)}px Roboto, "Noto Sans Arabic", sans-serif`;
  x.textBaseline = 'middle';
  x.textAlign = 'left';
  x.fillText(title, strip * 0.5, src.height + strip / 2);
  x.textAlign = 'right';
  x.fillText(`OWLCAD · ${new Date().toLocaleDateString('en-GB')}`, c.width - strip * 0.5, src.height + strip / 2);
  return c;
}
