import { compact } from './iban';
import type { Item, Recipient, Settings } from './types';

const key = (name: string) => name.toLocaleLowerCase('sl').replace(/[^\p{L}\p{N}]/gu, '');

/** Dopolni postavko iz imenika (po IBAN). Naslovov si ne izmišlja. */
export function applyDirectory(item: Item, directory: Recipient[]): Item {
  const iban = compact(item.iban);
  const hit = iban ? directory.find((r) => r.iban === iban) : undefined;
  if (!hit) {
    const sameName = directory.find((r) => item.name && key(r.name) === key(item.name));
    if (!sameName) return item;
    return {
      ...item,
      doubts: { ...item.doubts, iban: `IBAN se razlikuje od shranjenega v imeniku za »${sameName.name}« (${sameName.iban}). Preverite!` },
    };
  }
  const doubts = { ...item.doubts };
  let name = item.name;
  if (!name || key(name) !== key(hit.name)) {
    if (name) doubts.name = `Naziv iz imenika; na seznamu piše »${name}«.`;
    name = hit.name;
  }
  return {
    ...item,
    name,
    street: item.street || hit.street,
    city: item.city || hit.city,
    purpose: hit.purpose || item.purpose,
    purposeCode: hit.purposeCode || item.purposeCode,
    doubts,
  };
}

/** Shrani prejemnike potrjenih postavk. */
export function updateDirectory(directory: Recipient[], items: Item[]): Recipient[] {
  const map = new Map(directory.map((r) => [r.iban, r]));
  for (const it of items) {
    const iban = compact(it.iban);
    map.set(iban, {
      iban,
      name: it.name.trim(),
      street: it.street.trim(),
      city: it.city.trim(),
      purpose: it.purpose.trim(),
      purposeCode: it.purposeCode.trim(),
    });
  }
  return [...map.values()].sort((a, b) => a.name.localeCompare(b.name, 'sl'));
}

export function newItem(settings: Settings, partial: Partial<Item> = {}): Item {
  return {
    id: crypto.randomUUID(),
    no: '',
    name: '',
    street: '',
    city: '',
    iban: '',
    reference: '',
    amount: '',
    purposeCode: settings.defaultPurposeCode,
    purpose: settings.defaultPurpose,
    doubts: {},
    referenceConfirmed: false,
    ...partial,
  };
}
