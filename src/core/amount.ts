export const MAX_CENTS = 99_999_999_999;

/** »1.234,56« → 123456. Vrne napako namesto ugibanja. */
export function parseAmount(input: string): { cents: number; error?: undefined } | { cents?: undefined; error: string } {
  const s = input.replace(/\s+/g, '').replace(/(€|EUR)$/i, '');
  if (!s) return { error: 'Znesek manjka.' };
  let int: string, dec: string;
  const sl = /^(\d{1,3}(?:\.\d{3})+|\d+)(?:,(\d*))?$/.exec(s);
  const dot = /^(\d+)\.(\d*)$/.exec(s);
  if (sl) [int, dec] = [sl[1].replace(/\./g, ''), sl[2] ?? ''];
  else if (dot) [int, dec] = [dot[1], dot[2]];
  else return { error: s.startsWith('-') ? 'Znesek mora biti večji od 0.' : `Zneska »${input}« ne razumem (primer: 1.234,56).` };
  if (dec.length > 2) return { error: 'Znesek ima lahko največ 2 decimalki.' };
  const cents = Number(int) * 100 + Number(dec.padEnd(2, '0'));
  if (cents <= 0) return { error: 'Znesek mora biti večji od 0.' };
  if (cents > MAX_CENTS) return { error: 'Znesek je prevelik za UPN QR.' };
  return { cents };
}

export function formatCents(cents: number): string {
  const s = String(cents).padStart(3, '0');
  return `${s.slice(0, -2).replace(/\B(?=(\d{3})+$)/g, '.')},${s.slice(-2)}`;
}
