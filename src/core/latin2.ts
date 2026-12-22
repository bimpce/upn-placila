// ISO 8859-2 (ECI 000004). Tabela se izpelje iz TextDecoder, zato ni ročno prepisana.
const decoder = new TextDecoder('iso-8859-2');
const BYTE_OF = new Map<string, number>();
for (let b = 0x20; b < 256; b++) {
  if (b >= 0x7f && b <= 0x9f) continue; // nadzorni znaki
  BYTE_OF.set(decoder.decode(Uint8Array.of(b)), b);
}
BYTE_OF.set('\n', 0x0a);

export function invalidChars(text: string): string[] {
  return [...new Set([...text].filter((c) => c === '\n' || !BYTE_OF.has(c)))];
}

export function encodeLatin2(text: string): number[] {
  return [...text].map((c) => {
    const b = BYTE_OF.get(c);
    if (b === undefined) throw new Error(`Znak »${c}« ni v naboru ISO 8859-2.`);
    return b;
  });
}

export const decodeLatin2 = (bytes: Uint8Array) => decoder.decode(bytes);

/** Tipografske narekovaje, pomišljaje in trde presledke pretvori v navadne (ob uvozu, vidno v tabeli). */
export function tidyText(text: string): string {
  return text
    .normalize('NFC')
    .replace(/[„“”«»]/g, '"')
    .replace(/[‚‘’]/g, "'")
    .replace(/[–—−]/g, '-')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Znak & prepoznavanje prebere kot 4, 6, 8, £ ipd. Popravi le med besedama v slogu »Lease&Go«. */
export const fixAmpersand = (s: string) => s.replace(/(?<=\p{Ll})[468£$§%](?=\p{Lu}\p{Ll})/gu, '&');
