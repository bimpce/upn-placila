import { compact } from './iban';
import { compactReference } from './reference';
import { encodeLatin2 } from './latin2';
import { parseAmount } from './amount';
import type { Item, Payer } from './types';

export const MAX_PAYLOAD = 411;

/** Polja 1–19 po standardu ZBS. Vhod mora biti že preverjen. */
export function upnFields(item: Item, payer: Payer): string[] {
  const { cents, error } = parseAmount(item.amount);
  if (error !== undefined) throw new Error(error);
  return [
    'UPNQR',
    compact(payer.iban),
    '', // polog
    '', // dvig
    '', // referenca plačnika
    payer.name.trim(),
    payer.street.trim(),
    payer.city.trim(),
    String(cents).padStart(11, '0'),
    '', // datum plačila
    '', // nujno
    item.purposeCode.trim(),
    item.purpose.trim(),
    '', // rok plačila
    compact(item.iban),
    compactReference(item.reference),
    item.name.trim(),
    item.street.trim(),
    item.city.trim(),
  ];
}

export function upnPayload(fields: string[]): { text: string; bytes: number[] } {
  const body = fields.map((f) => f + '\n').join('');
  const text = `${body}${String([...body].length).padStart(3, '0')}\n`;
  const bytes = encodeLatin2(text);
  if (bytes.length > MAX_PAYLOAD)
    throw new Error(`Podatkov je preveč za kodo (${bytes.length} znakov, največ ${MAX_PAYLOAD}). Skrajšajte imena ali namen.`);
  return { text, bytes };
}
