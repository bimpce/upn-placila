// Samodejno krajšanje naziva in sestava namena plačila.
import { compactReference } from './reference';
import type { Item } from './types';

export const NAME_MAX = 33;
export const PURPOSE_MAX = 42;

/** Skrajša na največ `max` znakov, po možnosti na meji besede. */
export function shorten(text: string, max: number): string {
  const chars = [...text.trim()];
  if (chars.length <= max) return chars.join('');
  let cut = chars.slice(0, max).join('');
  const space = Math.max(cut.lastIndexOf(' '), cut.lastIndexOf('-'));
  if (!/[ -]/.test(chars[max]) && space >= max * 0.6) cut = cut.slice(0, space);
  return cut.replace(/[\s,.;:&/-]+$/, '');
}

/** Naziv in sklic brez »SIxx«. Sklic ostane cel, po potrebi se skrajša naziv. */
export function composePurpose(name: string, reference: string): string {
  const ref = compactReference(reference).replace(/^SI(\d{2})?/, '');
  if (!ref) return shorten(name, PURPOSE_MAX);
  const room = PURPOSE_MAX - [...ref].length - 1;
  return room > 0 ? `${shorten(name, room)} ${ref}`.trim() : shorten(ref, PURPOSE_MAX);
}

export const withPurpose = (item: Item): Item =>
  item.purposeManual ? item : { ...item, purpose: composePurpose(item.name, item.reference) };

/** Naziv: prvih 33 znakov, da se ohrani čim več (tudi pripis za pravno obliko). */
const cutName = (name: string) => [...name].slice(0, NAME_MAX).join('').replace(/[\s,.;:&/-]+$/, '');

export function withShortName(item: Item): Item {
  const name = item.name.trim();
  if ([...name].length <= NAME_MAX) return item;
  return {
    ...item,
    name: cutName(name),
    fullName: name,
    doubts: { ...item.doubts, name: `Skrajšano na ${NAME_MAX} znakov. Celoten naziv: »${name}«.` },
  };
}
