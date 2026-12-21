import { compact, ibanError } from './iban';
import { checkReference, compactReference } from './reference';
import { parseAmount } from './amount';
import { invalidChars } from './latin2';
import { upnFields, upnPayload } from './upn';
import type { FieldKey, Item, Payer } from './types';

export interface Issue {
  field: FieldKey | 'row';
  level: 'error' | 'warning';
  text: string;
}

function textIssue(value: string, label: string, max: number): string | null {
  const v = value.trim();
  if (!v) return `${label}: manjka.`;
  const length = [...v].length;
  if (length > max) return `${label}: ${length} znakov, dovoljenih je ${max}. Vpišite krajšo obliko.`;
  const bad = invalidChars(v);
  if (bad.length) return `${label}: nedovoljeni znaki ${bad.map((c) => `»${c}«`).join(' ')}.`;
  return null;
}

export function payerErrors(p: Payer): string[] {
  const errors = [
    textIssue(p.name, 'Ime plačnika', 33),
    textIssue(p.street, 'Ulica plačnika', 33),
    textIssue(p.city, 'Kraj plačnika', 33),
    p.iban.trim() ? ibanError(p.iban)?.replace(/^IBAN/, 'IBAN plačnika') : null,
  ];
  return errors.filter((e): e is string => !!e);
}

export function itemIssues(item: Item): Issue[] {
  const issues: Issue[] = [];
  const add = (field: Issue['field'], text: string | null | undefined, level: Issue['level'] = 'error') => {
    if (text) issues.push({ field, level, text });
  };
  add('name', textIssue(item.name, 'Naziv prejemnika', 33));
  add('street', textIssue(item.street, 'Ulica prejemnika', 33));
  add('city', textIssue(item.city, 'Kraj prejemnika', 33));
  add('iban', ibanError(item.iban));
  const ref = checkReference(item.reference);
  add('reference', ref.error);
  ref.warnings.forEach((w) => add('reference', w, 'warning'));
  if (ref.unverified && !item.referenceConfirmed) add('reference', 'Potrdite, da ste sklic preverili.');
  add('amount', parseAmount(item.amount).error);
  if (!/^[A-Z]{4}$/.test(item.purposeCode.trim())) add('purposeCode', 'Koda namena so 4 velike črke (npr. OTHR).');
  add('purpose', textIssue(item.purpose, 'Namen plačila', 42));
  return issues;
}

/** Podvojene postavke: isti IBAN, sklic in znesek. */
export function duplicateIds(items: Item[]): Set<string> {
  const groups = new Map<string, string[]>();
  for (const it of items) {
    const { cents } = parseAmount(it.amount);
    if (!it.iban.trim() || cents === undefined) continue;
    const key = [compact(it.iban), compactReference(it.reference), cents].join('|');
    groups.set(key, [...(groups.get(key) ?? []), it.id]);
  }
  return new Set([...groups.values()].filter((g) => g.length > 1).flat());
}

export function allIssues(items: Item[], payer: Payer): Map<string, Issue[]> {
  const dup = duplicateIds(items);
  return new Map(
    items.map((it) => {
      const issues = itemIssues(it);
      if (dup.has(it.id))
        issues.push({ field: 'row', level: 'warning', text: 'Podvojena postavka (isti IBAN, sklic in znesek).' });
      if (!issues.some((i) => i.level === 'error') && !payerErrors(payer).length) {
        try {
          upnPayload(upnFields(it, payer));
        } catch (e) {
          issues.push({ field: 'row', level: 'error', text: (e as Error).message });
        }
      }
      return [it.id, issues];
    }),
  );
}
