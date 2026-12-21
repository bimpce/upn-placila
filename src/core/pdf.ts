import { PDFDocument, rgb, type PDFFont } from 'pdf-lib';
import fontkit from '@pdf-lib/fontkit';
import { formatCents, parseAmount } from './amount';
import { formatIban } from './iban';
import { QUIET, type Matrix } from './qr';
import type { Item } from './types';

const MM = 72 / 25.4;

function wrap(text: string, font: PDFFont, size: number, width: number): string[] {
  const lines = [''];
  for (const word of text.split(' ')) {
    const next = lines.at(-1) ? `${lines.at(-1)} ${word}` : word;
    if (font.widthOfTextAtSize(next, size) <= width || !lines.at(-1)) lines[lines.length - 1] = next;
    else lines.push(word);
  }
  return lines;
}

/** A4, tri kode na stran, ob vsaki podatki za plačilo. */
export async function buildPdf(codes: { item: Item; matrix: Matrix }[], fonts: { regular: ArrayBuffer | Uint8Array; bold: ArrayBuffer | Uint8Array }): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  doc.registerFontkit(fontkit);
  const regular = await doc.embedFont(fonts.regular, { subset: true });
  const bold = await doc.embedFont(fonts.bold, { subset: true });
  const [W, H, block] = [210 * MM, 297 * MM, 99 * MM];
  const black = rgb(0, 0, 0);
  const grey = rgb(0.4, 0.4, 0.4);

  codes.forEach(({ item, matrix }, i) => {
    const page = i % 3 === 0 ? doc.addPage([W, H]) : doc.getPages().at(-1)!;
    const top = H - (i % 3) * block;
    const side = 75 * MM;
    const module = side / (matrix.size + 2 * QUIET);
    const left = 10 * MM + QUIET * module;
    const qrTop = top - 12 * MM - QUIET * module;
    // Sosednje temne module v vrstici združi v en pravokotnik.
    for (let y = 0; y < matrix.size; y++)
      for (let x = 0; x < matrix.size; x++) {
        if (!matrix.dark(x, y)) continue;
        let end = x + 1;
        while (end < matrix.size && matrix.dark(end, y)) end++;
        page.drawRectangle({ x: left + x * module, y: qrTop - (y + 1) * module, width: (end - x) * module, height: module + 0.05, color: black });
        x = end;
      }

    const x = 92 * MM;
    const width = W - x - 10 * MM;
    let y = top - 16 * MM;
    const field = (label: string, value: string, font = regular, size = 11) => {
      page.drawText(label, { x, y, size: 7.5, font: regular, color: grey });
      y -= size + 2;
      for (const line of wrap(value, font, size, width)) {
        page.drawText(line, { x, y, size, font, color: black });
        y -= size + 3;
      }
      y -= 3;
    };
    field('Prejemnik', item.name, bold, 12);
    field('Naslov', `${item.street}, ${item.city}`);
    field('IBAN', formatIban(item.iban));
    field('Sklic', item.reference.replace(/\s+/g, ''));
    field('Namen', `${item.purposeCode} ${item.purpose}`);
    field('Znesek', `${formatCents(parseAmount(item.amount).cents!)} EUR`, bold, 14);
    if (i % 3 !== 2) page.drawLine({ start: { x: 8 * MM, y: top - block }, end: { x: W - 8 * MM, y: top - block }, thickness: 0.5, color: grey, dashArray: [3, 3] });
  });
  return doc.save();
}
