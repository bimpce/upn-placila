import qrcodegen from 'nayuki-qr-code-generator';
import { readBarcodes } from 'zxing-wasm/reader';
import { decodeLatin2 } from './latin2';
import { upnFields, upnPayload } from './upn';
import { itemIssues, payerErrors } from './validate';
import type { Item, Payer } from './types';

export interface Matrix {
  size: number;
  dark: (x: number, y: number) => boolean;
}

/** Verzija 15, popravljanje napak M, bajtni način z ECI 000004. */
export function qrMatrix(bytes: number[]): Matrix {
  const { QrCode, QrSegment } = qrcodegen;
  const qr = QrCode.encodeSegments([QrSegment.makeEci(4), QrSegment.makeBytes(bytes)], QrCode.Ecc.MEDIUM, 15, 15, -1, false);
  return { size: qr.size, dark: (x, y) => qr.getModule(x, y) };
}

export const QUIET = 4;

export function rasterize(m: Matrix, scale: number) {
  const width = (m.size + 2 * QUIET) * scale;
  const data = new Uint8ClampedArray(width * width * 4).fill(255);
  for (let y = 0; y < width; y++)
    for (let x = 0; x < width; x++) {
      const mx = Math.floor(x / scale) - QUIET;
      const my = Math.floor(y / scale) - QUIET;
      if (mx >= 0 && my >= 0 && mx < m.size && my < m.size && m.dark(mx, my)) data.fill(0, (y * width + x) * 4, (y * width + x) * 4 + 3);
    }
  return { data, width, height: width, colorSpace: 'srgb' as const };
}

export interface UpnCode {
  id: string;
  matrix: Matrix;
  /** Polja 1–19, prebrana nazaj iz kode. */
  fields: string[];
}

/** Ustvari kodo samo za veljavno postavko in jo takoj dekodira ter primerja z vhodom. */
export async function createCode(item: Item, payer: Payer): Promise<UpnCode> {
  const errors = [...payerErrors(payer), ...itemIssues(item).filter((i) => i.level === 'error').map((i) => i.text)];
  if (errors.length) throw new Error(errors.join(' '));
  const expected = upnFields(item, payer);
  const { bytes } = upnPayload(expected);
  const matrix = qrMatrix(bytes);

  const [read] = await readBarcodes(rasterize(matrix, 3), { formats: ['QRCode'] });
  if (!read?.isValid) throw new Error('Preizkus kode ni uspel: ustvarjene kode ni mogoče prebrati.');
  if (read.bytes.length !== bytes.length || bytes.some((b, i) => read.bytes[i] !== b))
    throw new Error('Preizkus kode ni uspel: prebrani podatki se ne ujemajo z vhodnimi.');
  const lines = decodeLatin2(read.bytes).split('\n');
  const wrong = expected.findIndex((f, i) => lines[i] !== f);
  if (wrong >= 0) throw new Error(`Preizkus kode ni uspel pri polju ${wrong + 1}.`);
  return { id: item.id, matrix, fields: lines.slice(0, 19) };
}
