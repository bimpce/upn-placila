// Iz besed s položaji (PDF besedilo ali OCR) sestavi vrstice seznama obveznosti.
import { tidyText } from './latin2';
import { formatIban, ibanError } from './iban';
import { checkReference, compactReference } from './reference';
import { parseMessage } from './message';

export interface Word {
  text: string;
  x0: number;
  x1: number;
  y0: number;
  y1: number;
  /** 0–100; pri besedilnem PDF 100. */
  conf: number;
}

export interface ParsedRow {
  no: string;
  name: string;
  iban: string;
  reference: string;
  amount: string;
  /** Namen plačila, kadar ga vsebuje sporočilo; sicer se sestavi iz naziva in sklica. */
  purpose?: string;
  conf: { name: number; iban: number; reference: number; amount: number };
  y0: number;
  y1: number;
  /** Polja, pri katerih se branja iste slike razlikujejo, z drugimi prebranimi vrednostmi. */
  differs?: Partial<Record<'name' | 'iban' | 'reference' | 'amount' | 'purpose', string[]>>;
}

export interface ParseResult {
  rows: ParsedRow[];
  /** Skupni znesek, če ga seznam navaja. */
  total?: string;
}

interface Line {
  words: Word[];
  y0: number;
  y1: number;
}

const height = (w: { y0: number; y1: number }) => w.y1 - w.y0;
const median = (a: number[]) => [...a].sort((x, y) => x - y)[Math.floor(a.length / 2)] ?? 0;

export function groupLines(words: Word[]): Line[] {
  const lines: Line[] = [];
  for (const w of [...words].sort((a, b) => a.y0 + a.y1 - (b.y0 + b.y1))) {
    const mid = (w.y0 + w.y1) / 2;
    const line = lines.at(-1);
    if (line && mid >= line.y0 && mid <= line.y1) line.words.push(w);
    else lines.push({ words: [w], y0: w.y0, y1: w.y1 });
  }
  lines.forEach((l) => l.words.sort((a, b) => a.x0 - b.x0));
  return lines;
}

/** Pogoste OCR zamenjave v predponah (S1 56, 5I56, SIOO). Številk v jedru ne popravlja. */
function fixPrefix(t: string): string {
  return t.replace(/^[S5$][I1l|](?=[\dOo]{2})/, 'SI').replace(/^SI([\dOo]{2})/, (_, m: string) => 'SI' + m.replace(/[Oo]/g, '0'));
}

const AMOUNT = /^(\d{1,3}(\.\d{3})+|\d+)[,.]\d{1,2}$/;
const amountText = (t: string) => t.replace(/^[€|]+|(€|EUR|\|)+$/gi, '');
const isDigitsToken = (t: string) => /^[\d-]+$/.test(t);

interface Span {
  text: string;
  conf: number;
  x0: number;
  x1: number;
  used: Word[];
}

function takeSequence(words: Word[], start: number, accept: (sofar: string, next: Word, prev: Word) => boolean): Span {
  const used = [words[start]];
  let text = fixPrefix(words[start].text);
  for (let i = start + 1; i < words.length && accept(text, words[i], used.at(-1)!); i++) {
    used.push(words[i]);
    text += words[i].text;
  }
  return { text, used, conf: Math.min(...used.map((w) => w.conf)), x0: used[0].x0, x1: used.at(-1)!.x1 };
}

const LOOKALIKE: Record<string, string> = { O: '0', o: '0', D: '0', I: '1', l: '1', '|': '1', Z: '2', S: '5', $: '5', G: '6', B: '8' };

/**
 * IBAN, v katerem je prepoznavanje številke zamenjalo s črkami (»SIS6 …« namesto »SI56 …«).
 * Vrne popravljene besede; kontrolo po modulu 97 nato opravi preverjanje, polje pa je označeno.
 */
function repairIban(words: Word[], i: number): { used: Word[]; text: string } | null {
  if (!/^[S5$][I1l|!]/.test(words[i].text) || /^SI\d{17}$/.test(words[i].text)) return null;
  const used = [words[i]];
  let raw = words[i].text;
  // Sosednje skupine številk; enoten dolg zapis ostane sam.
  while (raw.length < 19 && words[i + used.length] && /^[\dOoIl]+$/.test(words[i + used.length].text)) {
    raw += words[i + used.length].text;
    used.push(words[i + used.length]);
  }
  // Odvečen ali manjkajoč znak v predponi (»SI156 …«): sprejme se le, če se ujema kontrola po modulu 97.
  const tail = [...raw.slice(-17)].map((c) => LOOKALIKE[c] ?? c).join('');
  if (raw.length !== 19) {
    const fits = raw.length >= 18 && raw.length <= 21 && /^\d{17}$/.test(tail) && !ibanError(`SI${tail}`);
    return fits ? { used, text: `SI${tail}` } : null;
  }
  const body = raw.slice(2);
  // Večina mora biti že številk, sicer gre za navadno besedo.
  if (body.replace(/\D/g, '').length < 13) return null;
  const digits = [...body].map((c) => LOOKALIKE[c] ?? c).join('');
  return /^\d{17}$/.test(digits) ? { used, text: `SI${digits}` } : null;
}

/** IBAN je SI + 17 številk (tudi v skupinah). Tako dolgega sklica brez vezajev ni. */
const startsIban = (words: Word[], i: number) => {
  if (/^SI56/i.test(fixPrefix(words[i].text))) return true;
  let text = fixPrefix(words[i].text);
  if (!/^SI\d*$/i.test(text)) return false;
  for (let j = i + 1; j < words.length && text.length < 19 && /^\d+$/.test(words[j].text); j++) text += words[j].text;
  return /^SI\d{17}$/i.test(text);
};
const startsReference = (w: Word) => /^(SI(?!56)(\d{2}|$)|RF(\d{2}|$))/i.test(fixPrefix(w.text));

/**
 * Sklic, ki ga po predponi ni bilo mogoče prepoznati: vse, kar stoji med IBAN in zneskom.
 * Besedila se ne zavrže. Popravi se le, če nastane pravilna oblika; sicer ostane, kot je prebrano,
 * in ga preverjanje označi kot napako.
 */
function leftoverReference(words: Word[], left: number, right: number): Span | undefined {
  const used = words.filter((w) => w.x0 >= left && w.x1 <= right && !/^(€|EUR)$/i.test(w.text) && /[\p{L}\p{N}]/u.test(w.text));
  const raw = used.map((w) => w.text).join('').replace(/^[|[\](){}:;.,'"]+|[|[\](){}:;.,'"]+$/g, '');
  if (raw.replace(/\D/g, '').length < 3) return undefined;
  return { text: fixReference(raw) ?? raw, used, conf: 0, x0: used[0].x0, x1: used.at(-1)!.x1 };
}

/** Sklic s pokvarjeno predpono (»S4129 …«, »SII2 …«). Vrne popravek le, če ga potrdi preverjanje. */
function fixReference(raw: string): string | null {
  const text = raw.replace(/[–—]/g, '-');
  if (!/^[S5$]/.test(text)) return null;
  const digits = (s: string) => [...s].map((c) => LOOKALIKE[c] ?? c).join('');
  const candidate = (cut: number) => {
    const c = `SI${digits(text.slice(cut))}`;
    return /^SI\d{2}[\d-]+$/.test(c) ? c : null;
  };
  const valid = (c: string) => !checkReference(c).error;
  // Najprej popravek, ki ga potrdi kontrolna številka. Drugi znak je lahko karkoli (»I« prebran kot »4«) ali pa je izpadel.
  for (const cut of [2, 1, 3]) {
    const c = candidate(cut);
    if (c?.startsWith('SI12') && valid(c)) return c;
  }
  const c = candidate(2);
  if (!c) return null;
  // Brez kontrolne številke: le če predpona očitno pomeni »SI«, ali za SI00 pravilne oblike.
  return /^[S5$][I1l|!L]/.test(text) || (c.startsWith('SI00') && valid(c)) ? c : null;
}

interface Extracted {
  no?: string;
  iban?: Span;
  reference?: Span;
  amount?: Span;
  rest: Word[];
}

function extract(line: Line): Extracted {
  let words = [...line.words];
  const out: Extracted = { rest: [] };
  const remove = (used: Word[]) => (words = words.filter((w) => !used.includes(w)));
  const h = median(words.map(height));

  const ibanAt = words.findIndex((_, i) => startsIban(words, i));
  const repaired = words.map((_, i) => repairIban(words, i)).find((r) => r !== null);
  if (repaired && repaired.used.map((w) => w.text).join('') !== repaired.text) {
    // Zanesljivost 0: uporabnik mora popravljeni IBAN primerjati s sliko.
    const { used, text } = repaired;
    out.iban = { text, used, conf: 0, x0: used[0].x0, x1: used.at(-1)!.x1 };
    remove(used);
  } else if (ibanAt >= 0) {
    out.iban = takeSequence(words, ibanAt, (sofar, next) => sofar.length < 19 && /^\d+$/.test(next.text) && sofar.length + next.text.length <= 19);
    remove(out.iban.used);
  }
  // Znesek: najbolj desna beseda z decimalkami.
  for (let i = words.length - 1; i >= 0; i--) {
    const t = amountText(words[i].text);
    if (!AMOUNT.test(t)) continue;
    let used = [words[i]];
    let text = t;
    // »1 234,56«: tisočice, ločene s presledkom.
    for (let j = i - 1; j >= 0 && /^\d{1,3}$/.test(words[j].text) && /^\d{3}[,.]/.test(text) && used[0].x0 - words[j].x1 < h * 0.7; j--) {
      used = [words[j], ...used];
      text = words[j].text + text;
    }
    out.amount = { text, used, conf: Math.min(...used.map((w) => w.conf)), x0: used[0].x0, x1: words[i].x1 };
    remove(used);
    break;
  }
  const refAt = words.findIndex(startsReference);
  if (refAt >= 0) {
    out.reference = takeSequence(words, refAt, (sofar, next, prev) => {
      if (/^(SI|RF)$/.test(sofar)) return /^\d/.test(next.text);
      const near = next.x0 - prev.x1 < height(prev) * 1.6;
      return near && (isDigitsToken(next.text) || (sofar.startsWith('RF') && /^[A-Z0-9]+$/.test(next.text)));
    });
    remove(out.reference.used);
    // »S12 …« brez črke I bi se sicer bralo kot model 21.
    const raw = out.reference.used.map((w) => w.text).join('');
    const fixed = /^SI/i.test(raw) ? null : fixReference(raw);
    if (fixed?.startsWith('SI12') && !checkReference(fixed).error) out.reference = { ...out.reference, text: fixed, conf: 0 };
  } else if (out.iban) {
    out.reference = leftoverReference(words, out.iban.x1, out.amount?.x0 ?? Infinity);
    if (out.reference) remove(out.reference.used);
  }
  // Zap. št.; pred njo je lahko smet od robov tabele (en ali dva znaka brez številk).
  const at = words.findIndex((w, i) => i < 3 && /^\d{1,3}[.,)|-]*$/.test(w.text) && words.slice(0, i).every((p) => p.text.length <= 2 && !/\d/.test(p.text)));
  if (at >= 0 && (out.iban || out.amount || out.reference)) {
    out.no = String(parseInt(words[at].text, 10));
    words = words.slice(at + 1);
  }
  // Kratke nezanesljive »besede« na koncu naziva so praviloma črte.
  while (words.length && words.at(-1)!.conf < 60 && words.at(-1)!.text.length <= 2) words = words.slice(0, -1);
  out.rest = words.filter((w) => !/^[|[\]_—–-]+$/.test(w.text) && !/^(€|EUR)$/i.test(w.text));
  return out;
}

interface Draft {
  main: Extracted;
  extra: Line[];
  y0: number;
  y1: number;
}

/**
 * Noga dokumenta lahko vsebuje IBAN in znesek (npr. podatke banke). Če ima seznam zap. št., se vrstica
 * brez nje sprejme le, če se vsaj v dveh stolpcih (IBAN, sklic, znesek) ujema z ostalimi vrsticami.
 */
function inTable(drafts: Draft[], h: number): Draft[] {
  const numbered = drafts.filter((d) => d.main.no);
  if (numbered.length < 2) return drafts;
  const columns = [(e: Extracted) => e.iban?.x0, (e: Extracted) => e.reference?.x0, (e: Extracted) => e.amount?.x1].map((x) => ({
    x,
    at: median(numbered.map((d) => x(d.main)).filter((v): v is number => v !== undefined)),
  }));
  const aligned = (e: Extracted) => columns.filter(({ x, at }) => x(e) !== undefined && Math.abs(x(e)! - at) <= h * 3).length;
  return drafts.filter((d) => d.main.no || aligned(d.main) >= 2);
}

export function parseWords(words: Word[]): ParseResult {
  const lines = groupLines(words.filter((w) => w.text.trim()));
  const h = median(words.map(height));
  let total: string | undefined;
  const drafts: Draft[] = [];
  const loose: Line[] = [];

  for (const line of lines) {
    const joined = line.words.map((w) => w.text).join(' ');
    if (/skupaj|vsota|total/i.test(joined)) {
      total = [...line.words].reverse().map((w) => amountText(w.text)).find((t) => AMOUNT.test(t)) ?? total;
      continue;
    }
    if (/zap\.|naziv|prejemnika|obveznosti|\(EUR\)/i.test(joined) && !/SI\s?\d{2}/i.test(joined)) continue;
    const main = extract(line);
    const isRow = main.iban || (main.amount && (main.reference || main.no));
    if (isRow) drafts.push({ main, extra: [], y0: line.y0, y1: line.y1 });
    else loose.push(line);
  }

  // Brez naslovne vrstice in zap. št. to ni seznam, temveč morda sporočilo z oznakami.
  const hasHeader = lines.some((l) => /zap\.|naziv\s+prejemnika|sklic\s+prejemnika\s+znesek/i.test(l.words.map((w) => w.text).join(' ')));
  if (!hasHeader && !drafts.some((d) => d.main.no)) {
    const message = parseMessage(
      lines.map((l) => ({ text: l.words.map((w) => w.text).join(' '), conf: Math.min(...l.words.map((w) => w.conf)), y0: l.y0, y1: l.y1 })),
    );
    if (message) return message;
  }
  const table = inTable(drafts, h);
  // Prelomljene vrstice pripiši najbližji postavki.
  const above = new Map<Draft, Line[]>();
  const reach = h * 1.3;
  for (const line of loose) {
    const prev = [...table].reverse().find((d) => d.y0 < line.y0);
    const next = table.find((d) => d.y0 > line.y0);
    const gapPrev = prev ? line.y0 - prev.y1 : Infinity;
    const gapNext = next ? next.y0 - line.y1 : Infinity;
    if (prev && gapPrev <= gapNext && gapPrev <= reach) {
      prev.extra.push(line);
      prev.y1 = Math.max(prev.y1, line.y1);
    } else if (next && gapNext <= reach) above.set(next, [...(above.get(next) ?? []), line]);
  }

  const rows = table.map((d): ParsedRow => {
    const { main } = d;
    let iban = main.iban?.text ?? '';
    let reference = main.reference?.text ?? '';
    let ibanConf = main.iban?.conf ?? 0;
    let refConf = main.reference?.conf ?? 0;
    let refSpan = main.reference;
    const nameBefore: Word[] = [];
    const nameAfter: Word[] = [];
    const nameRight = Math.min(main.iban?.x0 ?? Infinity, refSpan?.x0 ?? Infinity);
    const nameMain = main.rest.filter((w) => w.x0 < nameRight);

    const consume = (line: Line, target: Word[]) => {
      let rest = [...line.words];
      // Nadaljevanje sklica: številke v stolpcu sklica (ali predpona, ki je v glavni vrstici ni bilo).
      const extracted = extract(line);
      if (!extracted.reference && main.iban) extracted.reference = leftoverReference(rest, main.iban.x1, main.amount?.x0 ?? Infinity);
      if (!reference && extracted.reference) {
        refSpan = extracted.reference;
        reference = extracted.reference.text;
        refConf = extracted.reference.conf;
        rest = rest.filter((w) => !extracted.reference!.used.includes(w));
      }
      for (const w of [...rest]) {
        const t = w.text;
        if (iban && iban.length < 19 && /^\d+$/.test(t) && main.iban && w.x0 < main.iban.x1 && w.x1 > main.iban.x0) {
          iban += t;
          ibanConf = Math.min(ibanConf, w.conf);
        } else if (refSpan && isDigitsToken(t) && w.x1 > refSpan.x0 - h && w.x0 < refSpan.x1 + h * 2) {
          reference += t;
          refConf = Math.min(refConf, w.conf);
        } else continue;
        rest = rest.filter((r) => r !== w);
      }
      target.push(...rest.filter((w) => w.x0 < nameRight - h / 2 && /[\p{L}\p{N}]/u.test(w.text)));
    };
    (above.get(d) ?? []).forEach((l) => consume(l, nameBefore));
    d.extra.forEach((l) => consume(l, nameAfter));

    const nameWords = [...nameBefore, ...nameMain, ...nameAfter];
    return {
      no: main.no ?? '',
      name: tidyText(nameWords.map((w) => w.text).join(' ').replace(/\|/g, '').replace(/(\p{L})(?=(?:D\.O\.O|D\.D)\.?$)/u, '$1 ')),
      iban: iban ? formatIban(iban) : '',
      reference: compactReference(reference),
      // Decimalna pika, prebrana namesto vejice.
      amount: (main.amount?.text ?? '').replace(/^(\d+)\.(\d{1,2})$/, '$1,$2'),
      conf: {
        name: nameWords.length ? Math.min(...nameWords.map((w) => w.conf)) : 0,
        iban: ibanConf,
        reference: refConf,
        amount: main.amount?.conf ?? 0,
      },
      y0: Math.min(d.y0, ...(above.get(d) ?? []).map((l) => l.y0)),
      y1: d.y1,
    };
  });
  return { rows, total };
}
