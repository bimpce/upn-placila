import { parseAmount } from './amount';
import { formatIban } from './iban';
import type { Item } from './types';

export async function buildExcel(items: Item[], paid: Record<string, boolean>, notes: Record<string, string> = {}): Promise<ArrayBuffer> {
  const { default: ExcelJS } = await import('exceljs');
  const book = new ExcelJS.Workbook();
  const sheet = book.addWorksheet('Obveznosti', { views: [{ state: 'frozen', ySplit: 1 }], pageSetup: { orientation: 'landscape', fitToPage: true, fitToHeight: 0 } });
  const cols: [string, number][] = [
    ['Zap. št.', 9], ['Naziv prejemnika', 34], ['Ulica', 26], ['Kraj', 22], ['Račun prejemnika', 26], ['Sklic prejemnika', 24],
    ['Koda namena', 13], ['Namen plačila', 30], ['Znesek obveznosti (EUR)', 24], ['Plačano', 10], ['Opombe', 40],
  ];
  sheet.columns = cols.map(([header, width]) => ({ header, width }));
  items.forEach((it, i) => {
    const { cents } = parseAmount(it.amount);
    sheet.addRow([
      Number(it.no) || i + 1, it.name, it.street, it.city, formatIban(it.iban), it.reference.replace(/\s+/g, ''),
      it.purposeCode, it.purpose, cents === undefined ? it.amount : cents / 100, paid[it.id] ? 'da' : '', notes[it.id] ?? '',
    ]);
  });
  const last = items.length + 1;
  const sum = items.reduce((s, it) => s + (parseAmount(it.amount).cents ?? 0), 0);
  const total = sheet.addRow([]);
  total.getCell(8).value = 'Skupaj';
  total.getCell(9).value = { formula: `SUM(I2:I${last})`, result: sum / 100 };
  total.font = { bold: true };
  sheet.getColumn(9).numFmt = '#,##0.00';
  sheet.getRow(1).font = { bold: true };
  return (await book.xlsx.writeBuffer()) as ArrayBuffer;
}
