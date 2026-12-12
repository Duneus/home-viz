// Writes e2e/fixtures/files/plan-2pages.pdf: a hand-written PDF with vector content on two pages (A§9.7, no
// dependencies). Page 1 is a plan (walls as filled rectangles and a Helvetica label, which exercises pdf.js's
// bundled standard fonts); page 2 is mostly black, so a test can tell which page was rasterized.
// Run: pnpm --filter @hvm/e2e exec tsx fixtures/make-pdf.ts
import fs from 'node:fs';
import path from 'node:path';

const OUT = path.join(import.meta.dirname, 'files');

/** A4 in PDF points. At 300 DPI that is 2479 x 3508 px. */
export const PAGE = { width: 595, height: 842 } as const;

const rect = (x: number, y: number, w: number, h: number) => `${x} ${y} ${w} ${h} re f`;

const page1 = [
  '0.1 g',
  rect(100, 300, 400, 10), // bottom wall
  rect(100, 600, 400, 10), // top wall
  rect(100, 300, 10, 310), // left wall
  rect(490, 300, 10, 310), // right wall
  rect(295, 300, 10, 160), // partition
  'BT /F1 24 Tf 130 520 Td (LIVING ROOM) Tj ET',
  'BT /F1 18 Tf 330 420 Td (KITCHEN) Tj ET',
].join('\n');

const page2 = ['0 g', rect(40, 40, 515, 762)].join('\n');

function build(): Buffer {
  const objects: string[] = [];
  const add = (body: string) => objects.push(body);
  add('<< /Type /Catalog /Pages 2 0 R >>');
  add('<< /Type /Pages /Kids [3 0 R 4 0 R] /Count 2 >>');
  const pageOf = (contents: number) =>
    `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${PAGE.width} ${PAGE.height}] /Contents ${contents} 0 R /Resources << /Font << /F1 7 0 R >> >> >>`;
  add(pageOf(5));
  add(pageOf(6));
  const stream = (content: string) => `<< /Length ${Buffer.byteLength(content)} >>\nstream\n${content}\nendstream`;
  add(stream(page1));
  add(stream(page2));
  add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>');

  let out = '%PDF-1.4\n';
  const offsets: number[] = [];
  objects.forEach((body, i) => {
    offsets.push(Buffer.byteLength(out));
    out += `${i + 1} 0 obj\n${body}\nendobj\n`;
  });
  const xref = Buffer.byteLength(out);
  out += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (const offset of offsets) out += `${String(offset).padStart(10, '0')} 00000 n \n`;
  out += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(out, 'latin1');
}

fs.mkdirSync(OUT, { recursive: true });
const bytes = build();
fs.writeFileSync(path.join(OUT, 'plan-2pages.pdf'), bytes);
console.log(`plan-2pages.pdf: ${bytes.length} bytes`);
