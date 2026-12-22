import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import { prepareZXingModule, readBarcodes } from 'zxing-wasm/reader';
import { ibanError, mod97 } from '../src/core/iban';
import { checkReference, mod11Digit } from '../src/core/reference';
import { formatCents, parseAmount } from '../src/core/amount';
import { upnFields, upnPayload } from '../src/core/upn';
import { createCode, rasterize } from '../src/core/qr';
import { allIssues, itemIssues } from '../src/core/validate';
import { applyDirectory, newItem, updateDirectory } from '../src/core/directory';
import { parseWords, type Word } from '../src/core/parser';
import { binarize, removeRules, skewAngle } from '../src/core/image';
import { composePurpose, shorten, withPurpose, withShortName } from '../src/core/compose';
import { bareName, fromGleif, fromNominatim, preferExact, queryName, sameEntity } from '../src/core/lookup';
import { correctLeadingLetter, mergeResults } from '../src/core/merge';
import { invertIfDark } from '../src/core/image';
import { fixAmpersand } from '../src/core/latin2';
import { decodeLatin2 } from '../src/core/latin2';
import { emptySettings, type Item, type Payer } from '../src/core/types';

beforeAll(async () => {
  const wasm = readFileSync('node_modules/zxing-wasm/dist/reader/zxing_reader.wasm');
  await prepareZXingModule({ overrides: { wasmBinary: wasm.buffer.slice(wasm.byteOffset, wasm.byteOffset + wasm.byteLength) }, fireImmediately: true });
});

/** Umetni, a veljavni podatki. */
export const iban = (bban: string) => `SI${String(98 - mod97(bban + 'SI00')).padStart(2, '0')}${bban}`;
const payer: Payer = { name: 'Janez Čebelič', street: 'Šolska ulica 5', city: '2000 Maribor', iban: '' };
const item = (p: Partial<Item> = {}) =>
  withPurpose(newItem(emptySettings(), {
    name: 'Zavarovalnica Žužek d.d.',
    street: 'Miklošičeva 19',
    city: '1000 Ljubljana',
    iban: iban('020100012345678'),
    reference: 'SI00 123-456',
    amount: '1.234,56',
    purposeManual: p.purpose !== undefined,
    ...p,
  }));

describe('IBAN', () => {
  it('sprejme veljavnega, tudi s presledki', () => {
    expect(ibanError('SI56 0201 0001 2345 678')).toBe(ibanError('SI56020100012345678'));
    expect(ibanError(iban('020100012345678'))).toBeNull();
  });
  it('zavrne napačno kontrolo, dolžino in državo', () => {
    const good = iban('020100012345678');
    expect(ibanError(good.slice(0, -1) + ((Number(good.at(-1)) + 1) % 10))).toMatch(/modulu 97/);
    expect(ibanError(good.slice(0, -1))).toMatch(/17/);
    expect(ibanError('AT611904300234573201')).toMatch(/SI/);
  });
});

describe('sklic', () => {
  it('SI12: modul 11', () => {
    expect(mod11Digit('123456789012')).toBeTypeOf('number');
    const ok = '123456789012' + mod11Digit('123456789012');
    expect(checkReference('SI12 ' + ok).error).toBeUndefined();
    expect(checkReference('SI12' + ok.slice(0, -1) + ((Number(ok.at(-1)) + 1) % 10)).error).toMatch(/modulu 11/);
    expect(checkReference('SI121234567890120').error).toBeUndefined(); // objavljen primer
    expect(checkReference('SI12' + ok + '1').error).toBeDefined();
  });
  it('SI00: oblika', () => {
    expect(checkReference('SI00 12-34-56').error).toBeUndefined();
    for (const bad of ['SI00', 'SI00-1', 'SI001--2', 'SI001-2-3-4', 'SI00ABC', 'SI001234567890123', 'SI00123456789012-123456789', '123'])
      expect(checkReference(bad).error, bad).toBeDefined();
  });
  it('SI99, RF in nepreverjeni modeli', () => {
    expect(checkReference('SI99').error).toBeUndefined();
    expect(checkReference('RF18539007547034').error).toBeUndefined();
    expect(checkReference('RF19539007547034').error).toBeDefined();
    expect(checkReference('SI05 19-1235').unverified).toBe(true);
    expect(itemIssues(item({ reference: 'SI05191235' })).some((i) => i.level === 'error')).toBe(true);
    expect(itemIssues(item({ reference: 'SI05191235', referenceConfirmed: true })).some((i) => i.level === 'error')).toBe(false);
  });
});

describe('znesek', () => {
  it('slovenski zapis', () => {
    expect(parseAmount('1.234,56').cents).toBe(123456);
    expect(parseAmount('12,5 €').cents).toBe(1250);
    expect(parseAmount('99.90').cents).toBe(9990);
    expect(parseAmount('1.234').cents).toBe(123400);
    expect(formatCents(123456789)).toBe('1.234.567,89');
    expect(formatCents(5)).toBe('0,05');
  });
  it('zavrne 0, negativne, 3 decimalke in smeti', () => {
    for (const bad of ['0', '0,00', '-5', '1,234', '1,2,3', 'abc', '', '12.34,5']) expect(parseAmount(bad).error, bad).toBeDefined();
  });
});

describe('UPN QR', () => {
  it('zapis po standardu: vrstni red, LF, kontrolna vsota', () => {
    const { text } = upnPayload(upnFields(item(), payer));
    const lines = text.split('\n');
    expect(lines).toHaveLength(21);
    expect(lines[20]).toBe('');
    expect(lines[0]).toBe('UPNQR');
    expect(lines.slice(1, 5)).toEqual(['', '', '', '']);
    expect(lines[8]).toBe('00000123456');
    expect(lines[11]).toBe('OTHR');
    expect(lines[15]).toBe('SI00123-456');
    expect(Number(lines[19])).toBe(lines.slice(0, 19).join('\n').length + 1);
    expect(lines[19]).toHaveLength(3);
  });
  it('dekodirana koda: verzija 15, M, ECI 4, ISO 8859-2, enaki podatki', async () => {
    const it1 = item({ name: 'Čšžćđ ČŠŽĆĐ lizing', purpose: 'Obrok št. 12 - žig' });
    const code = await createCode(it1, payer);
    expect(code.matrix.size).toBe(77);
    const [read] = await readBarcodes(rasterize(code.matrix, 4), { formats: ['QRCode'] });
    expect(read.ecLevel).toBe('M');
    expect(read.version).toBe('15');
    expect(read.hasECI).toBe(true);
    const fields = decodeLatin2(read.bytes).split('\n');
    expect(fields[5]).toBe(payer.name);
    expect(fields[12]).toBe(it1.purpose);
    expect(fields[16]).toBe(it1.name);
    expect(fields[14]).toBe(it1.iban);
  });
  it('najdaljša dovoljena polja še gredo v kodo', async () => {
    const long = (n: number) => 'Ž'.repeat(n);
    const p = { name: long(33), street: long(33), city: long(33), iban: iban('020100012345678') };
    const code = await createCode(item({ name: long(33), street: long(33), city: long(33), purpose: long(42), reference: 'SI00123456789012-12345678' }), p);
    expect(code.fields[16]).toBe(long(33));
  });
  it('ob napaki ne ustvari kode', async () => {
    await expect(createCode(item({ name: 'A'.repeat(34) }), payer)).rejects.toThrow(/krajšo/);
    await expect(createCode(item({ amount: '0' }), payer)).rejects.toThrow(/večji od 0/);
    await expect(createCode(item({ name: 'Cena € d.o.o.' }), payer)).rejects.toThrow(/nedovoljeni/);
    await expect(createCode(item({ street: '' }), payer)).rejects.toThrow(/Ulica/);
    await expect(createCode(item(), { ...payer, name: '' })).rejects.toThrow(/plačnika/);
  });
  it('opozori na podvojene postavke', () => {
    const a = item();
    const b = item({ reference: 'SI00123-456', amount: '1234,56' });
    const c = item({ amount: '1' });
    const issues = allIssues([a, b, c], payer);
    const dup = (x: Item) => issues.get(x.id)!.some((i) => i.text.startsWith('Podvojena'));
    expect([dup(a), dup(b), dup(c)]).toEqual([true, true, false]);
  });
});

describe('imenik', () => {
  it('dopolni po IBAN in opozori na spremenjen IBAN', () => {
    const dir = updateDirectory([], [item({ name: 'Kratko ime' })]);
    const filled = applyDirectory(item({ name: 'Zelo dolgo uradno ime prejemnika d.o.o. Ljubljana', street: '', city: '' }), dir);
    expect(filled).toMatchObject({ name: 'Kratko ime', street: 'Miklošičeva 19', city: '1000 Ljubljana' });
    expect(filled.doubts.name).toMatch(/uradno/);
    const other = applyDirectory(item({ name: 'Kratko ime', iban: iban('030000000000001'), street: '' }), dir);
    expect(other.doubts.iban).toMatch(/razlikuje/);
    expect(other.street).toBe('');
  });
});

/** Besede iz »ročno postavljene« tabele: [x, y, besedilo]. */
function words(cells: [number, number, string][]): Word[] {
  return cells.flatMap(([x, y, text]) => {
    let at = x;
    return text.split(' ').map((t) => {
      const w = { text: t, x0: at, x1: at + t.length * 6, y0: y, y1: y + 10, conf: 100 };
      at = w.x1 + 4;
      return w;
    });
  });
}

describe('razčlenjevanje seznama', () => {
  const header: [number, number, string][] = [[0, 0, 'Zap. št.'], [50, 0, 'Naziv prejemnika'], [220, 0, 'Račun prejemnika'], [380, 0, 'Sklic prejemnika'], [520, 0, 'Znesek obveznosti (EUR)']];
  it('združi prelomljene sklice in nazive', () => {
    const r = parseWords(words([
      ...header,
      [0, 30, '1.'], [50, 30, 'Zavarovalnica Primer'], [220, 30, 'SI56 0201 0001 2345 678'], [380, 30, 'SI12 123456'], [540, 30, '45,90'],
      [50, 42, 'd.d.'], [380, 42, '7890120'],
      [0, 70, '2.'], [50, 70, 'Lizing hiša'], [220, 70, 'SI56 6100 0000 1234 567'], [380, 70, 'SI00 2026-'], [540, 70, '1.250,00'],
      [380, 82, '000123'],
      [400, 120, 'Skupaj'], [530, 120, '1.295,90'],
    ]));
    expect(r.total).toBe('1.295,90');
    expect(r.rows).toHaveLength(2);
    expect(r.rows[0]).toMatchObject({ no: '1', name: 'Zavarovalnica Primer d.d.', iban: 'SI56 0201 0001 2345 678', reference: 'SI121234567890120', amount: '45,90' });
    expect(r.rows[1]).toMatchObject({ no: '2', name: 'Lizing hiša', reference: 'SI002026-000123', amount: '1.250,00' });
  });
  it('prepozna IBAN tudi brez predpone SI56', () => {
    const r = parseWords(words([...header, [0, 30, '1.'], [50, 30, 'Nekdo'], [220, 30, 'SI27 0201 0001 2345 678'], [380, 30, 'SI00 1'], [540, 30, '10,00']]));
    expect(r.rows[0]).toMatchObject({ iban: 'SI27 0201 0001 2345 678', reference: 'SI001' });
  });
  it('odstrani smet ob zap. št.', () => {
    const r = parseWords(words([...header, [0, 30, "' 2. Nekdo"], [220, 30, 'SI56 0201 0001 2345 678'], [380, 30, 'SI00 1'], [540, 30, '10,00']]));
    expect(r.rows[0]).toMatchObject({ no: '2', name: 'Nekdo' });
  });
  it('IBAN s črkami namesto številk popravi, označi in ne doda nazivu', () => {
    const good = iban('020100012345656');
    const misread = 'SIS' + good.slice(3).replace('0', 'O');
    for (const text of [misread, misread.replace(/(.{4})(?=.)/g, '$1 ')]) {
      const r = parseWords(words([...header, [0, 30, '2.'], [50, 30, 'Zavarovalnica'], [220, 30, text], [380, 30, 'SI00 1'], [540, 30, '14,21']]));
      expect(r.rows[0].name).toBe('Zavarovalnica');
      expect(r.rows[0].iban.replace(/ /g, '')).toBe('SI' + misread.slice(2).replace('S', '5').replace('O', '0'));
      expect(r.rows[0].conf.iban).toBe(0);
    }
  });
  it('sklica, ki ga ne prepozna po predponi, ne zavrže', () => {
    const row = (ref: string, y = 30): Word[] =>
      words([...header, [0, 30, '6.'], [50, 30, 'Lizing'], [220, 30, 'SI56 0201 0001 2345 678'], [380, y, ref], [540, 30, '30,17']]);
    const read = (ref: string, y?: number) => parseWords(row(ref, y)).rows[0];
    // Črke namesto številk v predponi in modelu.
    expect(read('SII2 1234567890120').reference).toBe('SI121234567890120');
    expect(read('SIOO 2026-15').reference).toBe('SI002026-15');
    expect(read('S|I2 1234567890120').conf.reference).toBe(0);
    // Brez predpone: ostane, kot je prebrano, preverjanje pa ga označi.
    expect(read('776-2026/15').reference).toBe('776-2026/15');
    expect(checkReference('776-2026/15').error).toBeDefined();
    // Na svoji vrstici pod postavko.
    expect(read('SII2 1234567890120', 43).reference).toBe('SI121234567890120');
    expect(read('SII2 1234567890120', 43).name).toBe('Lizing');
  });
  it('popravi predpono sklica le, če ga potrdi kontrola; IBAN z odvečnim znakom', () => {
    const si12 = '123456789012' + mod11Digit('123456789012');
    const good = iban('020100012345678');
    const read = (account: string, ref: string) =>
      parseWords(words([...header, [0, 30, '9.'], [50, 30, 'LEASE GOD.O.O.'], [220, 30, account], [380, 30, ref], [540, 30, '20.65']])).rows[0];
    for (const bad of [`S4${'12' + si12}`, `S${'12' + si12}`, `SI412${si12}`.replace('SI4', 'S4')])
      expect(read(good, bad).reference, bad).toBe('SI12' + si12);
    const wrong = si12.slice(0, -1) + ((Number(si12.at(-1)) + 1) % 10);
    expect(read(good, 'S412' + wrong).reference).toBe('S412' + wrong);
    const r = read('SI1' + good.slice(2), 'SI12' + si12);
    expect(r.iban.replace(/ /g, '')).toBe(good);
    expect(r).toMatchObject({ reference: 'SI12' + si12, name: 'LEASE GO D.O.O.', amount: '20,65' });
  });
  it('noge dokumenta ne šteje za postavko', () => {
    const table: [number, number, string][] = [
      ...header,
      [0, 30, '1.'], [50, 30, 'Prvi'], [220, 30, 'SI56 0201 0001 2345 678'], [380, 30, 'SI00 1'], [540, 30, '10,00'],
      [0, 45, '2.'], [50, 45, 'Drugi'], [220, 45, 'SI56 0201 0001 2345 678'], [380, 45, 'SI00 2'], [540, 45, '20,00'],
    ];
    const footer: [number, number, string][] = [[0, 200, 'p.p. registrirana IBAN: SI56 3300 0330 0000 034. SWIFT koda: ABCDSI22. Znesek kapitala: 89.958.958,47']];
    expect(parseWords(words([...table, ...footer])).rows.map((r) => r.name)).toEqual(['Prvi', 'Drugi']);
    // Vrstica v stolpcih tabele, ki ji zap. št. ni bila prebrana, ostane.
    const unnumbered: [number, number, string][] = [[50, 60, 'Tretji'], [220, 60, 'SI56 0201 0001 2345 678'], [380, 60, 'SI00 3'], [540, 60, '30,00']];
    expect(parseWords(words([...table, ...unnumbered, ...footer])).rows.map((r) => r.name)).toEqual(['Prvi', 'Drugi', 'Tretji']);
  });
  it('vrstice z neberljivim IBAN ne izpusti', () => {
    const r = parseWords(words([...header, [0, 30, '1.'], [50, 30, 'Nekdo'], [220, 30, '???'], [380, 30, 'SI00 1'], [540, 30, '10,00']]));
    expect(r.rows).toHaveLength(1);
    expect(r.rows[0].iban).toBe('');
  });
  it('navpično sredinjena celica: del sklica nad vrstico', () => {
    const r = parseWords(words([
      ...header,
      [380, 30, 'SI00 11112222-'],
      [0, 36, '1.'], [50, 36, 'Nekdo'], [220, 36, 'SI56 0201 0001 2345 678'], [540, 36, '10,00'],
      [380, 42, '3333'],
    ]));
    expect(r.rows[0].reference).toBe('SI0011112222-3333');
  });
});

describe('priprava posnetka', () => {
  const [w, h] = [600, 300];
  const picture = (deg: number) => {
    const gray = new Uint8ClampedArray(w * h).fill(220);
    const t = Math.tan((deg * Math.PI) / 180);
    for (let row = 40; row < 260; row += 40)
      for (let x = 20; x < 580; x++) if (x % 9 < 6) for (let d = 0; d < 8; d++) gray[(row + d + Math.round((x - 300) * t)) * w + x] = 40;
    return gray;
  };
  it('izmeri nagib', () => {
    for (const deg of [-3, 0, 1.5]) expect(skewAngle(binarize(picture(deg), w, h), w, h)).toBeCloseTo(deg, 0);
  });
  it('odstrani dolgo črto, kratke pusti', () => {
    const ink = new Uint8Array(w * h);
    ink.fill(1, 100 * w, 101 * w);
    ink.fill(1, 200 * w + 10, 200 * w + 30);
    const out = removeRules(ink, w, h);
    expect(out[100 * w + 300]).toBe(0);
    expect(out[200 * w + 20]).toBe(1);
  });
});

describe('naziv in namen', () => {
  const long = 'Zavarovalnica Vzajemna pomoč delniška družba d.d.';
  it('skrajša na 33 znakov in to označi', () => {
    const short = withShortName(item({ name: long }));
    expect([...short.name].length).toBeLessThanOrEqual(33);
    expect(short.name).toBe('Zavarovalnica Vzajemna pomoč deln');
    expect(short.fullName).toBe(long);
    expect(short.doubts.name).toContain(long);
    expect(shorten('A'.repeat(40), 33)).toHaveLength(33);
  });
  it('namen: naziv in sklic brez SI, največ 42, sklic cel', () => {
    expect(composePurpose('Lizing d.o.o.', 'SI00 2026-123')).toBe('Lizing d.o.o. 2026-123');
    expect(composePurpose('Komunala', 'SI121234567890120')).toBe('Komunala 1234567890120');
    expect(composePurpose('Komunala', 'SI99')).toBe('Komunala');
    const p = composePurpose(long, 'SI00123456789012-12345678');
    expect([...p].length).toBeLessThanOrEqual(42);
    expect(p.endsWith(' 123456789012-12345678')).toBe(true);
  });
  it('ročno vpisan namen ostane', () => {
    expect(withPurpose(item({ purpose: 'Moj namen', purposeManual: true })).purpose).toBe('Moj namen');
    expect(withPurpose(item()).purpose).toBe('Zavarovalnica Žužek d.d. 123-456');
  });
});

describe('iskanje naslova', () => {
  it('ujemanje naziva', () => {
    expect(bareName('Primer d.o.o.')).toBe('Primer');
    expect(sameEntity('Primer Zavarovalnica d.d.', 'ZAVAROVALNICA PRIMER, d.d.')).toBe(true);
    expect(sameEntity('Primer d.d.', 'Drugi d.d.')).toBe(false);
  });
  it('naziv s pripisom za pravno obliko', () => {
    const full = 'ZAVAROVALNICA TRIGLAV D.D-NALOZBENO';
    expect(queryName(full)).toBe('ZAVAROVALNICA TRIGLAV');
    expect(sameEntity(full, 'ZAVAROVALNICA TRIGLAV, d.d.')).toBe(true);
    const short = withShortName(item({ name: full, reference: 'SI00123456-7654321' }));
    expect(short.name).toBe('ZAVAROVALNICA TRIGLAV D.D-NALOZBE');
    expect(withPurpose({ ...short, purposeManual: false }).purpose).toBe('ZAVAROVALNICA TRIGLAV D.D 123456-7654321');
  });
  it('natančno ujemanje ima prednost', () => {
    const a = (name: string) => ({ name, street: name, city: 'x', source: 'GLEIF' as const });
    const hits = [a('PRIMER, d.d.'), a('Primer Zdravstvena zavarovalnica d.d.')];
    expect(preferExact(hits, 'Primer d.d.')).toEqual([hits[0]]);
    expect(preferExact(hits, 'Prim')).toEqual(hits);
  });
  it('odstrani vodilne ničle hišne številke', () => {
    const data = [{ attributes: { entity: { legalName: { name: 'Primer d.d.' }, legalAddress: { country: 'SI', addressLines: ['Testna cesta 019'], postalCode: '1000', city: 'Ljubljana' } } } }];
    expect(fromGleif({ data }, 'Primer')[0].street).toBe('Testna cesta 19');
  });
  it('prebere odgovora in zavrže neujemajoče ali nepopolne', () => {
    const record = (name: string) => ({ attributes: { entity: { legalName: { name }, legalAddress: { country: 'SI', addressLines: ['Testna cesta 1'], postalCode: '1000', city: 'Ljubljana' } } } });
    expect(fromGleif({ data: [record('Primer d.d.'), record('Nekaj drugega d.d.')] }, 'Primer')).toEqual([
      { name: 'Primer d.d.', street: 'Testna cesta 1', city: '1000 Ljubljana', source: 'GLEIF' },
    ]);
    const place = (house_number?: string) => ({ name: 'Primer', address: { road: 'Testna cesta', house_number, postcode: '2000', city: 'Maribor' } });
    expect(fromNominatim([place(), place('7')], 'Primer d.o.o.')).toEqual([{ name: 'Primer', street: 'Testna cesta 7', city: '2000 Maribor', source: 'OpenStreetMap' }]);
  });
});

describe('več branj iste slike', () => {
  const si12 = '123456789012' + mod11Digit('123456789012');
  const read = (p: Partial<Record<'name' | 'iban' | 'reference' | 'amount', string>>, height = 100) => ({
    height,
    result: {
      rows: [{ no: '1', name: 'Nekdo', iban: iban('020100012345678'), reference: 'SI00123-456', amount: '29,51', ...p,
        conf: { name: 100, iban: 100, reference: 100, amount: 100 }, y0: height * 0.1, y1: height * 0.2 }],
    },
  });
  it('večina in kontrola odločita, razlike so označene', () => {
    const [row] = mergeResults([
      read({ reference: 'SI100123-456', amount: '' }),
      read({ amount: '29,57' }, 200),
      read({}, 300),
    ]).rows;
    expect(row).toMatchObject({ reference: 'SI00123-456', amount: '29,57' });
    expect(row.differs!.amount).toEqual(['29,51']);
    expect(row.differs!.reference).toEqual(['SI100123-456']);
    expect(row.differs!.iban).toBeUndefined();
  });
  it('kontrolna številka premaga večino', () => {
    const wrong = si12.slice(0, -1) + ((Number(si12.at(-1)) + 1) % 10);
    const [row] = mergeResults([read({ reference: 'SI12' + wrong }), read({ reference: 'SI12' + wrong }), read({ reference: 'SI12' + si12 })]).rows;
    expect(row.reference).toBe('SI12' + si12);
  });
});

it('odstrani kratko smet pred nazivom, če je drugo branje nima', () => {
  const read = (name: string) => ({
    height: 100,
    result: { rows: [{ no: '4', name, iban: '', reference: '', amount: '', conf: { name: 100, iban: 0, reference: 0, amount: 0 }, y0: 10, y1: 20 }] },
  });
  expect(mergeResults([read('Bi Nekdo d.d.'), read('Nekdo d.d.'), read('Nekdo d.d')]).rows[0].name).toBe('Nekdo d.d.');
});

describe('sporočilo z enim plačilom', () => {
  const si12 = '123456789012' + mod11Digit('123456789012');
  const account = iban('020100012345678');
  const spaced = account.replace(/(.{4})(?=.)/g, '$1 ');
  const lines = (texts: string[]): Word[] => words(texts.map((t, i) => [0, i * 16, t] as [number, number, string]));
  it('prebere račun, sklic v dveh vrsticah, znesek in podpis', () => {
    const r = parseWords(lines([
      'Stanje dolga po pogodbi st. X123 znasa 29,51 EUR.', 'Podatki za nakazilo:', `Stevilka racuna: ${spaced}`,
      'Referencna stevilka: SI12', si12, 'Znesek: 29,51 EUR.', 'Hvala, NLB Lease4Go',
    ]));
    expect(r.rows).toHaveLength(1);
    expect(r.rows[0]).toMatchObject({ name: 'NLB Lease&Go', iban: spaced, reference: 'SI12' + si12, amount: '29,51' });
  });
  it('s strešicami in oznakami IBAN, Sklic, Prejemnik', () => {
    const r = parseWords(lines(['Prejemnik: Komunala d.o.o.', `IBAN: ${account}`, 'Sklic: SI00 12-34', 'Znesek: 1.250,00 EUR']));
    expect(r.rows[0]).toMatchObject({ name: 'Komunala d.o.o.', reference: 'SI0012-34', amount: '1.250,00' });
  });
  it('navadnega besedila ne šteje za sporočilo', () => {
    expect(parseWords(lines(['Znesek: 5,00', 'Lep pozdrav'])).rows).toHaveLength(0);
  });
  it('obrne temno ozadje', () => {
    const dark = Uint8ClampedArray.from([20, 20, 20, 230]);
    expect(invertIfDark(dark)).toBe(true);
    expect([...dark]).toEqual([235, 235, 235, 25]);
  });
});

it('namen iz sporočila: besedilo od »hitrega« do »znaša«, tudi čez dve vrstici', () => {
  const account = iban('020100012345678');
  const text = ['Stanje dolga iz naslova hitrega kredita po', 'pogodbi st. X1234567 znasa 29,51 EUR.', `Stevilka racuna: ${account}`, 'Referencna stevilka: SI00 12-34', 'Znesek: 29,51 EUR.'];
  const r = parseWords(words(text.map((t, i) => [0, i * 16, t] as [number, number, string])));
  expect(r.rows[0].purpose).toBe('hitrega kredita po pogodbi st. X1234567');
  expect([...r.rows[0].purpose!].length).toBeLessThanOrEqual(42);
});

it('začetno črko številke pogodbe popravi le z večino in ujemajočimi številkami', () => {
  const reads = (r: string) => r.split(' ');
  expect(correctLeadingLetter('61234567', reads('G1234567. G1234567 G1234567 G1234567 68 61234567'))).toBe('G1234567');
  expect(correctLeadingLetter('61234567', reads('G1234567 61234567 61234567 61234567'))).toBe('61234567');
  // Nepovezane besede ne štejejo; en sam glas za črko ni dovolj.
  expect(correctLeadingLetter('61234567', reads('hitrega st. G1234567 61234567 G1234567 G1234567'))).toBe('G1234567');
  expect(correctLeadingLetter('61234567', reads('G1234567 68'))).toBe('61234567');
  expect(correctLeadingLetter('61234567', reads('G1234999 G1234999 G1234999'))).toBe('61234567');
});

it('v sporočilu popravi »SL12« le, če se ujema kontrolna številka', () => {
  const si12 = '123456789012' + mod11Digit('123456789012');
  const wrong = si12.slice(0, -1) + ((Number(si12.at(-1)) + 1) % 10);
  const read = (ref: string) =>
    parseWords(words([`IBAN: ${iban('020100012345678')}`, `Referencna stevilka: SL12 ${ref}`, 'Znesek: 5,00'].map((t, i) => [0, i * 16, t] as [number, number, string]))).rows[0];
  expect(read(si12).reference).toBe('SI12' + si12);
  expect(read(wrong).reference).toBe('SL12' + wrong);
});

it('popravi znak &, prebran kot številka ali £', () => {
  for (const c of ['4', '6', '8', '£']) expect(fixAmpersand(`NLB Lease${c}Go`)).toBe('NLB Lease&Go');
  for (const keep of ['Studio 54', 'B2B Plus', 'Blok6', 'A4 Tisk', 'Lease&Go']) expect(fixAmpersand(keep)).toBe(keep);
});
