// Iskanje naslova po nazivu. Na splet gre SAMO naziv prejemnika, in le po soglasju uporabnika.
import { tidyText } from './latin2';

export const LOOKUP_HOSTS = ['https://api.gleif.org', 'https://nominatim.openstreetmap.org'];

export interface Address {
  name: string;
  street: string;
  city: string;
  source: 'GLEIF' | 'OpenStreetMap';
}

const LEGAL_FORM = /[\s,]+(d\.\s?d\.|d\.\s?o\.\s?o\.|s\.\s?p\.|d\.\s?n\.\s?o\.|k\.\s?d\.)(?=$|[\s,])/gi;
/** Za iskanje: samo del pred pravno obliko (»X D.D-NALOŽBENO« → »X«). */
export const queryName = (name: string) => bareName(name.split(/[\s,]+d\.\s?(?:d|o\.\s?o|n\.\s?o)(?![\p{L}])/iu)[0]);

export const bareName = (name: string) => name.replace(LEGAL_FORM, ' ').replace(/\s+/g, ' ').trim();

const words = (s: string) => bareName(s).toLocaleLowerCase('sl').split(/[^\p{L}\p{N}]+/u).filter((w) => w.length > 1);

/** Zadetek mora vsebovati vse besede iskanega naziva (ali začetke, če je naziv odrezan). */
export function sameEntity(query: string, found: string): boolean {
  const have = words(found);
  const want = words(queryName(query));
  return want.length > 0 && want.every((w) => have.some((h) => h.startsWith(w)));
}

/** Če se natanko en zadetek po nazivu popolnoma ujema, ostali niso zanimivi. */
export function preferExact(hits: Address[], query: string): Address[] {
  const key = (s: string) => words(s).sort().join(' ');
  const exact = hits.filter((h) => key(h.name) === key(queryName(query)));
  return exact.length === 1 ? exact : hits;
}

export function fromGleif(json: any, query: string): Address[] {
  return (json?.data ?? []).flatMap((record: any) => {
    const entity = record?.attributes?.entity;
    const name: string = entity?.legalName?.name ?? '';
    const names = [name, ...(entity?.otherNames ?? []).map((n: any) => n?.name ?? '')];
    const a = entity?.legalAddress;
    if (!a || a.country !== 'SI' || !names.some((n) => sameEntity(query, n))) return [];
    // GLEIF hišne številke dopolni z ničlami (»cesta 019«).
    const street = tidyText((a.addressLines ?? []).join(', ')).replace(/(^|\s)0+(?=\d)/g, '$1');
    const city = tidyText(`${a.postalCode ?? ''} ${a.city ?? ''}`.replace(/\bSI-/, ''));
    return street && city ? [{ name, street, city, source: 'GLEIF' as const }] : [];
  });
}

export function fromNominatim(json: any, query: string): Address[] {
  return (Array.isArray(json) ? json : []).flatMap((place: any) => {
    const a = place?.address ?? {};
    const name: string = place?.name ?? '';
    const town = a.city ?? a.town ?? a.village;
    const road = a.road ?? a.village ?? a.hamlet;
    if (!sameEntity(query, name) || !road || !a.house_number || !a.postcode || !town) return [];
    return [{ name, street: tidyText(`${road} ${a.house_number}`), city: tidyText(`${a.postcode} ${town}`), source: 'OpenStreetMap' as const }];
  });
}

const unique = (list: Address[]) => [...new Map(list.map((a) => [`${a.street}|${a.city}`.toLocaleLowerCase('sl'), a])).values()].slice(0, 5);

async function getJson(url: string): Promise<unknown> {
  const res = await fetch(url, { headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(10_000), referrerPolicy: 'origin' });
  if (!res.ok) throw new Error(`Strežnik je vrnil napako ${res.status}.`);
  return res.json();
}

let lastOsm = 0;

/** Najprej register pravnih oseb (sedež), sicer OpenStreetMap (največ ena zahteva na sekundo). */
export async function findAddress(name: string): Promise<Address[]> {
  const bare = queryName(name);
  if (!bare) return [];
  const gleif = new URLSearchParams({ 'filter[entity.legalName]': bare, 'filter[entity.legalAddress.country]': 'SI', 'page[size]': '10' });
  let failure: unknown;
  try {
    const hits = fromGleif(await getJson(`${LOOKUP_HOSTS[0]}/api/v1/lei-records?${gleif}`), name);
    if (hits.length) return unique(preferExact(hits, name));
  } catch (e) {
    failure = e;
  }
  await new Promise((r) => setTimeout(r, Math.max(0, lastOsm + 1100 - Date.now())));
  lastOsm = Date.now();
  const osm = new URLSearchParams({ q: bare, countrycodes: 'si', format: 'jsonv2', addressdetails: '1', limit: '10', 'accept-language': 'sl' });
  const hits = unique(fromNominatim(await getJson(`${LOOKUP_HOSTS[1]}/search?${osm}`), name));
  if (!hits.length && failure) throw failure;
  return hits;
}
