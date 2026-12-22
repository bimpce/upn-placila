import { mod97 } from './iban';

export interface ReferenceCheck {
  error?: string;
  warnings: string[];
  /** Model, za katerega kontrolne številke ne preverjamo; uporabnik mora sklic potrditi. */
  unverified?: boolean;
}

export const compactReference = (s: string) => s.replace(/\s+/g, '').toUpperCase();

/** Kontrolna številka po modulu 11: uteži 2, 3, … 13 z desne; 10 in 11 dasta 0. */
export function mod11Digit(data: string): number {
  let sum = 0;
  for (let i = 0; i < data.length; i++) sum += Number(data[data.length - 1 - i]) * (i + 2);
  const d = 11 - (sum % 11);
  return d >= 10 ? 0 : d;
}

/** SI model + največ trije deli po 12 številk (skupaj 20), ločeni z vezajem. */
function shapeError(body: string): string | null {
  if (!/^[\d-]+$/.test(body)) return 'Za modelom so dovoljene samo številke in vezaji.';
  const parts = body.split('-');
  if (parts.length > 3) return 'Sklic ima lahko največ dva vezaja.';
  if (parts.some((p) => !p)) return 'Sklic ima prazen del (vezaj na začetku, koncu ali dvojni vezaj).';
  if (parts.some((p) => p.length > 12)) return 'Posamezen del sklica ima lahko največ 12 številk.';
  if (parts.join('').length > 20) return 'Sklic ima lahko skupaj največ 20 številk.';
  return null;
}

export function checkReference(input: string): ReferenceCheck {
  const ref = compactReference(input);
  const fail = (error: string) => ({ error, warnings: [] });
  if (!ref) return fail('Sklic manjka (če ga ni, vpišite SI99).');

  if (ref.startsWith('RF')) {
    if (!/^RF\d{2}[A-Z0-9]{1,21}$/.test(ref)) return fail('Sklic RF ni pravilne oblike.');
    if (mod97(ref.slice(4) + ref.slice(0, 4)) !== 1) return fail('Kontrolni številki sklica RF nista pravilni.');
    return { warnings: [] };
  }

  const m = /^SI(\d{2})(.*)$/.exec(ref);
  if (!m) return fail('Sklic se mora začeti s SI in dvomestnim modelom (ali z RF).');
  const [, model, body] = m;

  if (model === '99') return body ? fail('Pri SI99 za modelom ne sme biti ničesar.') : { warnings: [] };
  if (!body) return fail(`Za SI${model} manjka številka sklica.`);

  if (model === '12') {
    if (!/^\d+$/.test(body)) return fail('Pri SI12 so za modelom samo številke, brez vezajev.');
    if (body.length < 2 || body.length > 13) return fail('Pri SI12 ima sklic največ 13 številk (s kontrolno).');
    if (mod11Digit(body.slice(0, -1)) !== Number(body.slice(-1)))
      return fail('Sklic SI12 ni veljaven (kontrola po modulu 11). Preverite številke.');
    return {
      warnings: body.length < 13 ? ['SI12 ima po pravilih 13 številk (z vodilnimi ničlami); preverite, da ni katera izpadla.'] : [],
    };
  }

  const shape = shapeError(body);
  if (shape) return fail(shape);
  if (model === '00') return { warnings: [] };
  return { warnings: [`Modela SI${model} aplikacija ne preverja. Sklic skrbno primerjajte z izvirnikom.`], unverified: true };
}

/** Črke, ki jih prepoznavanje zamenja s številkami. */
export const LOOKALIKE: Record<string, string> = { O: '0', o: '0', D: '0', I: '1', l: '1', '|': '1', Z: '2', S: '5', $: '5', G: '6', B: '8' };

/** Sklic s pokvarjeno predpono (»S4129 …«, »SII2 …«). Vrne popravek le, če ga potrdi preverjanje. */
export function fixReference(raw: string): string | null {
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
