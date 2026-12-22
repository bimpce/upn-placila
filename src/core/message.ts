// Posamezno plačilo v sporočilu (SMS, e-pošta): podatki so ob oznakah in ne v tabeli.
import { formatIban, ibanError } from './iban';
import { tidyText } from './latin2';
import { checkReference, compactReference, fixReference } from './reference';
import type { ParsedRow, ParseResult } from './parser';

export interface TextLine {
  text: string;
  conf: number;
  y0: number;
  y1: number;
}

// Brez strešic jih pišejo tudi sporočila SMS.
const IBAN_LABEL = /(?:ra[cč]una?|\bIBAN|\bTRR)\s*:/i;
const REFERENCE_LABEL = /(?:referen[cč]na\s+[sš]tevilka|referenca|sklic(?:\s+prejemnika)?)\s*:/i;
const AMOUNT_LABEL = /(?:znesek(?:\s+pla[cč]ila)?|za\s+pla[cč]ilo)\s*:/i;
const NAME_LABEL = /(?:prejemnik|upnik)\s*:/i;
const SIGNATURE = /^(?:hvala|lep(?:o)?\s+pozdrav(?:ljeni)?|s\s+spo[sš]tovanjem)\b[\s,.!:]*/i;

/** Končno piko stavka odstrani, piko kratice (»d.o.o.«) pusti. Znak & se pogosto prebere kot 4. */
const cleanName = (s: string) =>
  tidyText(s)
    .replace(/[\s,!]+$/, '')
    .replace(/(?<!\.\p{L})\.$/u, '')
    .replace(/(?<=\p{Ll})4(?=\p{Lu})/gu, '&');

const after = (text: string, label: RegExp) => {
  const m = label.exec(text);
  return m ? text.slice(m.index + m[0].length).trim() : null;
};

function readIban(text: string): string {
  const s = text.replace(/\s+/g, '').replace(/^[S5$][I1l|]/, 'SI');
  return /^SI\d{17}/i.exec(s)?.[0] ?? '';
}

interface Found {
  value: string;
  lines: TextLine[];
}

/** Vrednost ob oznaki; če se nadaljuje ali začne v naslednji vrstici, jo pridruži. */
function labelled(lines: TextLine[], label: RegExp, complete: (v: string) => boolean): Found[] {
  return lines.flatMap((line, i) => {
    let value = after(line.text, label);
    if (value === null) return [];
    const used = [line];
    const next = lines[i + 1];
    if (!complete(value) && next && /^[\d\s-]+\.?$/.test(next.text)) {
      value = `${value} ${next.text}`.trim();
      used.push(next);
    }
    return [{ value, lines: used }];
  });
}

export function parseMessage(lines: TextLine[]): ParseResult | null {
  const ibans = labelled(lines, IBAN_LABEL, (v) => !!readIban(v));
  const references = labelled(lines, REFERENCE_LABEL, (v) => !checkReference(v.replace(/\.$/, '')).error);
  const amounts = labelled(lines, AMOUNT_LABEL, (v) => /\d[.,]\d{2}/.test(v));
  // Sporočilo prepoznamo šele, ko sta ob oznakah vsaj dva od treh podatkov.
  if ([ibans, references, amounts].filter((f) => f.length).length < 2) return null;

  const signature = lines.findIndex((l) => SIGNATURE.test(l.text));
  const signed = signature < 0 ? '' : lines[signature].text.replace(SIGNATURE, '') || lines[signature + 1]?.text || '';
  const named = labelled(lines, NAME_LABEL, () => true);
  const count = Math.max(ibans.length, references.length, amounts.length);

  // Namen: besedilo od »hitrega« do »znaša« (sporočilo o dolgu iz hitrega kredita).
  const purposes = [...lines.map((l) => l.text).join(' ').matchAll(/\b(hitrega\b.*?)[\s,]+zna[sš]a(?![\p{L}])/giu)].map((m) => tidyText(m[1]));
  const rows = Array.from({ length: count }, (_, i): ParsedRow => {
    const [a, r, z, n] = [ibans[i] ?? (ibans.length === 1 ? ibans[0] : undefined), references[i], amounts[i], named[i] ?? named[0]];
    const used = [a, r, z].flatMap((f) => f?.lines ?? []);
    const conf = (f?: Found) => (f ? Math.min(...f.lines.map((l) => l.conf)) : 0);
    // »SL12 …« in podobno: popravek velja, če ga potrdi preverjanje.
    const read = compactReference((r?.value ?? '').replace(/\.$/, ''));
    const fixed = checkReference(read).error ? fixReference(read) : null;
    const repaired = fixed && !checkReference(fixed).error ? fixed : null;
    const iban = readIban(a?.value ?? '');
    const amount = /\d{1,3}(?:\.\d{3})*,\d{2}|\d+\.\d{2}/.exec(z?.value ?? '')?.[0] ?? '';
    return {
      no: String(i + 1),
      name: cleanName(n?.value ?? signed),
      // Neveljavnega ne skrijemo: preverjanje ga označi.
      iban: iban ? formatIban(iban) : (a?.value ?? ''),
      reference: repaired ?? read,
      amount: amount.replace(/^(\d+)\.(\d{2})$/, '$1,$2'),
      purpose: purposes[i],
      // Naziv iz podpisa je sklepanje, zato ga je treba preveriti.
      conf: { name: n ? conf(n) : 0, iban: iban && !ibanError(iban) ? 100 : conf(a), reference: repaired ? 0 : conf(r), amount: conf(z) },
      y0: Math.min(...used.map((l) => l.y0)),
      y1: Math.max(...used.map((l) => l.y1)),
    };
  });
  return { rows };
}
