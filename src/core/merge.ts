// Združi več branj iste slike: vsako se zmoti drugje, razlike pa pokažejo, kaj je treba preveriti.
import { parseAmount } from './amount';
import { ibanError } from './iban';
import { checkReference } from './reference';
import type { ParsedRow, ParseResult } from './parser';

export type MergeField = 'name' | 'iban' | 'reference' | 'amount';

export interface Pass {
  result: ParseResult;
  /** Višina prebrane slike; položaji vrstic se primerjajo kot delež višine. */
  height: number;
}

/** 2 = prestane kontrolo, 1 = ni napake, a je ni mogoče preveriti, 0 = napaka. */
function score(field: MergeField, value: string): number {
  if (field === 'iban') return ibanError(value) ? 0 : 2;
  if (field === 'amount') return parseAmount(value).error ? 0 : 2;
  if (field === 'reference') {
    const check = checkReference(value);
    return check.error ? 0 : check.unverified ? 1 : 2;
  }
  return 1;
}

/** Ali vrednost potrjuje kontrolna številka (ne le oblika). */
const hasChecksum = (field: MergeField, value: string) => field === 'iban' || (field === 'reference' && /^(SI12|RF)/.test(value));

function pick(field: MergeField, values: string[]) {
  const filled = values.filter(Boolean);
  const votes = (v: string) => filled.filter((x) => x === v).length;
  // Stabilno razvrščanje: ob izenačenju obvelja zgodnejše branje.
  const best = [...filled].sort((a, b) => score(field, b) - score(field, a) || votes(b) - votes(a))[0] ?? '';
  // Druge verjetne različice; očitno neveljavne niso zanimive, če imamo veljavno.
  const others = [...new Set(values.filter((v) => v !== best && (score(field, v) > 0 || score(field, best) === 0)))];
  const sure = votes(best) === values.length || (votes(best) >= 2 && (hasChecksum(field, best) && score(field, best) === 2));
  return { best, others: others.filter(Boolean), sure };
}

export function mergeResults(passes: Pass[]): ParseResult {
  const center = (r: ParsedRow, h: number) => (r.y0 + r.y1) / 2 / h;
  // Izhodišče je branje z največ vrsticami, da nobena ne izpade.
  const base = passes.reduce((a, b) => (b.result.rows.length > a.result.rows.length ? b : a));
  const rows = base.result.rows.map((row) => {
    const at = center(row, base.height);
    const reach = (row.y1 - row.y0) / base.height / 2 + 0.005;
    const same = passes.map((p) =>
      p === base ? row : p.result.rows.find((r) => Math.abs(center(r, p.height) - at) <= reach),
    );
    const merged: ParsedRow = { ...row, conf: { ...row.conf }, differs: {} };
    for (const field of ['name', 'iban', 'reference', 'amount'] as const) {
      let values = same.map((r) => r?.[field] ?? '');
      // Kratka smet pred nazivom (rob tabele), ki je drugo branje nima.
      if (field === 'name') values = values.map((v) => values.find((u) => u && v.length - u.length <= 4 && v.endsWith(` ${u}`)) ?? v);
      const { best, others, sure } = pick(field, values);
      merged[field] = best;
      const winner = same.find((r) => r?.[field] === best);
      merged.conf[field] = winner?.conf[field] ?? 0;
      if (!sure && best) merged.differs![field] = others;
    }
    // Namen: večina izmed branj, ki ga vsebujejo.
    const purposes = same.map((r) => r?.purpose ?? '');
    if (purposes.some(Boolean)) {
      const { best, others, sure } = pick('name', purposes);
      merged.purpose = best;
      if (!sure) merged.differs!.purpose = others;
    }
    merged.no = same.map((r) => r?.no).find(Boolean) ?? '';
    return merged;
  });
  return { rows, total: passes.map((p) => p.result.total).find(Boolean) };
}

/**
 * Številka pogodbe iz več branj. V celotni sliki se začetna črka (»G«) rada prebere kot številka (»6«).
 * Zamenja se samo prvi znak: vsi ostali se morajo ujemati, črko pa mora videti več branj kot številko.
 */
export function correctLeadingLetter(code: string, reads: string[]): string {
  const same = reads
    .map((r) => r.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, ''))
    .filter((r) => r.length === code.length && r.slice(1) === code.slice(1));
  const count = (v: string) => same.filter((x) => x === v).length;
  const best = same.filter((r) => /^[A-Z]/.test(r)).sort((a, b) => count(b) - count(a))[0];
  return best && count(best) >= 2 && count(best) > count(code) ? best : code;
}
