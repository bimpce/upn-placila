export const compact = (s: string) => s.replace(/\s+/g, '').toUpperCase();

export function mod97(digitsAndLetters: string): number {
  let rest = 0;
  for (const c of digitsAndLetters) {
    const v = parseInt(c, 36);
    rest = (rest * (v > 9 ? 100 : 10) + v) % 97;
  }
  return rest;
}

/** Vrne opis napake ali null. Slovenski IBAN: SI + 17 številk. */
export function ibanError(input: string): string | null {
  const iban = compact(input);
  if (!iban) return 'IBAN manjka.';
  if (!iban.startsWith('SI')) return 'IBAN se mora začeti s SI.';
  if (!/^SI\d{17}$/.test(iban)) return `IBAN mora biti SI in 17 številk (zdaj ${iban.length - 2} znakov za SI).`;
  if (mod97(iban.slice(4) + iban.slice(0, 4)) !== 1) return 'IBAN ni veljaven (kontrola po modulu 97). Preverite številke.';
  return null;
}

export const formatIban = (s: string) => compact(s).replace(/(.{4})(?=.)/g, '$1 ');
