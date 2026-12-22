// Celoten potek v pravem brskalniku. Zagon: npm run build && npm run e2e
import { spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import ExcelJS from 'exceljs';
import { PDFDocument } from 'pdf-lib';
import { prepareZXingModule, readBarcodes } from 'zxing-wasm/reader';
import { makeSamples, pw, rows, total } from './make-samples.mjs';

const OUT = 'e2e-out';
const BASE = 'http://localhost:4173/';
await makeSamples(OUT);
const server = spawn('npx', ['vite', 'preview', '--port', '4173', '--strictPort'], { stdio: 'ignore', detached: true });
const stop = () => { try { process.kill(-server.pid); } catch {} };
process.on('exit', stop);
for (let i = 0; i < 50; i++) { try { await fetch(BASE); break; } catch { await new Promise((r) => setTimeout(r, 200)); } }

const browser = await pw.chromium.launch();
const context = await browser.newContext({ viewport: { width: 1360, height: 900 }, acceptDownloads: true });
const page = await context.newPage();
const external = [], errors = [];
context.on('request', (r) => { const u = r.url(); if (!/gleif|nominatim/.test(u) && !u.startsWith(BASE) && !/^(blob|data):/.test(u)) external.push(u); });
page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
page.on('pageerror', (e) => errors.push(e.message));
page.on('dialog', (d) => d.accept());
await page.goto(BASE);

const tab = (name) => page.getByRole('navigation').getByRole('button', { name, exact: true }).click();
const values = (label) => page.getByLabel(label, { exact: true }).evaluateAll((els) => els.map((e) => e.value));
const compact = (s) => s.replace(/\s+/g, '');

async function importAndCheck(file) {
  await tab('Uvoz');
  await page.locator('input[type=file]').setInputFiles(`${OUT}/${file}`);
  await page.getByRole('heading', { name: 'Preverite podatke' }).waitFor({ timeout: 120_000 });
  const got = {
    name: await values('Naziv prejemnika'), iban: (await values('IBAN')).map(compact),
    ref: (await values('Sklic')).map(compact), amount: await values('Znesek'),
  };
  const want = { name: rows.map((r) => r.name), iban: rows.map((r) => r.iban), ref: rows.map((r) => compact(r.ref.join(''))), amount: rows.map((r) => r.amount) };
  let wrong = 0;
  for (const k of Object.keys(want)) rows.forEach((_, i) => { if (got[k][i] !== want[k][i]) { wrong++; console.log(`  ${file} vrstica ${i + 1} ${k}: »${got[k][i]}« namesto »${want[k][i]}«`); } });
  assert.equal(got.iban.length, rows.length, 'število vrstic');
  console.log(`${file}: pravilnih polj ${rows.length * 4 - wrong}/${rows.length * 4}`);
  return wrong;
}

// Brez plačnika je ob gumbu napisan razlog
await page.getByRole('button', { name: 'Vnesi ročno' }).click();
await page.getByRole('button', { name: 'Vnesi podatke plačnika' }).waitFor();
assert.ok(await page.getByRole('button', { name: /Potrdi in ustvari kode/ }).isDisabled());

// Nastavitve plačnika
await tab('Nastavitve');
await page.getByLabel('Ime in priimek').fill('Janez Čebelič');
await page.getByLabel('Ulica in št.').fill('Šolska ulica 5');
await page.getByLabel('Pošta in kraj').fill('2000 Maribor');

// Iskanje naslovov: strežnika sta nadomeščena, zato preizkus ne pošilja ničesar na splet.
let lookups = 0;
await context.route(/api\.gleif\.org|nominatim\.openstreetmap\.org/, (route) => {
  lookups++;
  const url = new URL(route.request().url());
  const q = url.searchParams.get('filter[entity.legalName]');
  const body = q
    ? { data: q.startsWith('Komunala') ? [{ attributes: { entity: { legalName: { name: 'Komunala Žužemberk' }, legalAddress: { country: 'SI', addressLines: ['Iskana ulica 9'], postalCode: '8360', city: 'Žužemberk' } } } }] : [] }
    : [];
  return route.fulfill({ json: body, headers: { 'access-control-allow-origin': '*' } });
});

const imageWrong = await importAndCheck('seznam.png');
await page.screenshot({ path: `${OUT}/preverjanje-slika.png` });
assert.equal(await importAndCheck('seznam.pdf'), 0, 'besedilni PDF mora biti prebran brez napak');
assert.ok(await page.getByText('Vsota se ujema').isVisible());

assert.equal((await values('Namen plačila'))[0], 'Zavarovalnica Primer d.d. 1234567890120');
assert.equal(lookups, 0, 'brez soglasja ni zahtevkov');
await page.getByRole('button', { name: 'Poišči manjkajoče naslove na spletu' }).click();
await page.getByText(/Brez zadetka: 3/).waitFor();
assert.equal((await values('Ulica prejemnika'))[2], 'Iskana ulica 9');
console.log('Iskanje naslovov: vpisan najden naslov, ostali prazni');

// Brez naslova ni kode
assert.ok(await page.getByRole('button', { name: /Potrdi in ustvari kode \(1\)/ }).isVisible());
for (let i = 0; i < rows.length; i++) {
  await page.getByLabel('Ulica prejemnika').nth(i).fill(`Testna ulica ${i + 1}`);
  await page.getByLabel('Kraj prejemnika').nth(i).fill('1000 Ljubljana');
}
// Napačen IBAN prepreči kodo
const ibanBox = page.getByLabel('IBAN', { exact: true }).first();
await ibanBox.fill(rows[0].iban.slice(0, -1) + ((+rows[0].iban.at(-1) + 1) % 10));
assert.ok(await page.getByText(/kontrola po modulu 97/).isVisible());
assert.ok(await page.getByRole('button', { name: /ustvari kode \(3\)/ }).isVisible());
await ibanBox.fill(rows[0].iban);
await page.screenshot({ path: `${OUT}/preverjanje.png` });
await page.getByRole('button', { name: /ustvari kode \(4\)/ }).click();
await page.getByText('Ustvarjenih kod: 4').waitFor();
await page.screenshot({ path: `${OUT}/kode.png` });

const get = async (name) => {
  const [d] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name }).click()]);
  const path = `${OUT}/${d.suggestedFilename()}`;
  await d.saveAs(path);
  return path;
};

const book = new ExcelJS.Workbook();
await book.xlsx.readFile(await get('Izvozi Excel'));
const sheet = book.worksheets[0];
assert.equal(sheet.getRow(2).getCell(5).value.replace(/ /g, ''), rows[0].iban);
assert.equal(sheet.getRow(3).getCell(9).value, 1250);
assert.equal(sheet.getRow(6).getCell(9).value.formula, 'SUM(I2:I5)');
assert.equal(sheet.getRow(6).getCell(9).value.result, 1329.35);
console.log('Excel: vrstice in vsota', total, 'OK');

// PDF: stran nariše pdf.js, kode na njej pa dekodira ZXing.
const pdfPath = await get('Izvozi PDF');
assert.equal((await PDFDocument.load(readFileSync(pdfPath))).getPageCount(), 2);
const wasm = readFileSync('node_modules/zxing-wasm/dist/reader/zxing_reader.wasm');
prepareZXingModule({ overrides: { wasmBinary: wasm.buffer.slice(wasm.byteOffset, wasm.byteOffset + wasm.byteLength) } });
const viewerContext = await browser.newContext({ serviceWorkers: 'block' });
const viewer = await viewerContext.newPage();
await viewer.goto(BASE);
await viewer.route('**/__pdfjs.mjs', (r) => r.fulfill({ contentType: 'text/javascript', body: readFileSync('node_modules/pdfjs-dist/build/pdf.min.mjs') }));
const pages = await viewer.evaluate(async (b64) => {
  const pdfjs = await import(new URL('__pdfjs.mjs', location.href).href);
  pdfjs.GlobalWorkerOptions.workerSrc = new URL('vendor/pdfjs/pdf.worker.min.mjs', location.href).href;
  const pdf = await pdfjs.getDocument({ data: Uint8Array.from(atob(b64), (c) => c.charCodeAt(0)) }).promise;
  const out = [];
  for (let n = 1; n <= pdf.numPages; n++) {
    const p = await pdf.getPage(n), viewport = p.getViewport({ scale: 2 });
    const canvas = Object.assign(document.createElement('canvas'), { width: viewport.width, height: viewport.height });
    await p.render({ canvas, viewport }).promise;
    out.push(canvas.toDataURL().split(',')[1]);
  }
  return out;
}, readFileSync(pdfPath).toString('base64'));
const decoded = [];
for (const [i, b64] of pages.entries()) {
  const png = Buffer.from(b64, 'base64');
  (await import('node:fs')).writeFileSync(`${OUT}/pdf-stran-${i + 1}.png`, png);
  for (const r of await readBarcodes(new Uint8Array(png), { formats: ['QRCode'], maxNumberOfSymbols: 3 })) decoded.push(new TextDecoder('iso-8859-2').decode(r.bytes).split('\n'));
}
assert.equal(decoded.length, 4);
for (const [i, r] of rows.entries()) {
  const f = decoded.find((d) => d[14] === r.iban);
  assert.ok(f, `koda za vrstico ${i + 1}`);
  assert.deepEqual(
    [f[5], f[8], f[15], f[16], f[17], f[18]],
    ['Janez Čebelič', String(Math.round(+r.amount.replace('.', '').replace(',', '.') * 100)).padStart(11, '0'), compact(r.ref.join('')), r.name, `Testna ulica ${i + 1}`, '1000 Ljubljana'],
  );
}
console.log('PDF: 2 strani, vse 4 kode dekodirane in enake vhodnim podatkom');

// Telefon: plačevanje, ohranitev po ponovnem nalaganju in brez povezave
await page.setViewportSize({ width: 390, height: 844 });
await tab('Plačevanje');
await page.getByText('Koda 1 od 4').waitFor();
await page.getByRole('button', { name: 'Označi kot plačano' }).click();
await page.getByText('Koda 2 od 4 · plačanih 1').waitFor();
await page.screenshot({ path: `${OUT}/telefon.png`, fullPage: true });
await page.evaluate(() => navigator.serviceWorker.ready);
await context.setOffline(true);
await page.reload();
await page.getByText('Koda 2 od 4 · plačanih 1').waitFor();
console.log('Brez povezave: aplikacija in oznaka »plačano« ostaneta');

// Imenik dopolni naslove ob novem uvozu (še vedno brez povezave)
await page.setViewportSize({ width: 1360, height: 900 });
await importAndCheck('seznam.png');
assert.deepEqual(await values('Ulica prejemnika'), rows.map((_, i) => `Testna ulica ${i + 1}`));
console.log('Imenik: naslovi dopolnjeni; OCR deluje brez povezave');

assert.deepEqual(external, [], 'brez zunanjih zahtevkov');
console.log('Zunanjih zahtevkov: 0');
console.log('Napake v konzoli:', errors.length ? errors : 'ni');
console.log('Napačno prebranih polj na sliki:', imageWrong);
await browser.close();
stop();
process.exit(0);
