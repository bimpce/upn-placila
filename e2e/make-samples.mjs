// Vzorčna seznama (umetni podatki): slika in besedilni PDF s prelomljenimi sklici.
import { createRequire } from 'node:module';
import { execSync } from 'node:child_process';
import { mkdirSync } from 'node:fs';
const require = createRequire(import.meta.url);
let pw;
try { pw = require('playwright'); } catch { pw = require(`${execSync('npm root -g').toString().trim()}/playwright`); }

const mod97 = (s) => [...s].reduce((r, c) => { const v = parseInt(c, 36); return (r * (v > 9 ? 100 : 10) + v) % 97; }, 0);
const iban = (b) => `SI${String(98 - mod97(b + 'SI00')).padStart(2, '0')}${b}`;
// Slovenski račun: zadnji številki sta kontrolni, zato je IBAN vedno SI56.
const account = (d) => iban(d + String(98 - mod97(d + '00')).padStart(2, '0'));
const spaced = (s) => s.replace(/(.{4})(?=.)/g, '$1 ');
const si12 = (d) => { let sum = 0; [...d].reverse().forEach((c, i) => (sum += c * (i + 2))); const k = 11 - (sum % 11); return d + (k >= 10 ? 0 : k); };

export const rows = [
  { no: '1', name: 'Zavarovalnica Primer d.d.', iban: account('0201000123456'), ref: ['SI12 123456', si12('123456789012').slice(6)], amount: '45,90' },
  { no: '2', name: 'Lizing Češnja d.o.o.', iban: account('6100000001234'), ref: ['SI00 2026-', '000123-77'], amount: '1.250,00' },
  { no: '3', name: 'Komunala Žužemberk', iban: account('1910000000987'), ref: ['SI12 ' + si12('500012340009')], amount: '23,45' },
  { no: '4', name: 'Šolski sklad Đurđevac', iban: account('3300000012345'), ref: ['SI00 45-2026'], amount: '10,00' },
];
export const total = '1.329,35';

const html = `<meta charset="utf-8"><style>body{font:15px Arial;margin:30px;width:1000px}table{border-collapse:collapse;width:100%}
td,th{border:1px solid #333;padding:8px 10px;vertical-align:top;text-align:left}td:last-child{text-align:right}</style>
<h3>Seznam mesečnih obveznosti</h3><table><tr><th>Zap. št.</th><th>Naziv prejemnika</th><th>Račun prejemnika</th><th>Sklic prejemnika</th><th>Znesek obveznosti (EUR)</th></tr>
${rows.map((r) => `<tr><td>${r.no}.</td><td>${r.name}</td><td>${spaced(r.iban)}</td><td>${r.ref.join('<br>')}</td><td>${r.amount}</td></tr>`).join('')}
<tr><td></td><td>Skupaj</td><td></td><td></td><td>${total}</td></tr></table>
<p style="margin-top:60px">Pozivamo vas, da neplačano obveznost poravnate sami.</p>
<p style="font-size:12px">Banka Primer d.d., registrirana IBAN: SI56 3300 0330 0000 034, SWIFT koda: ABCDSI22.<br>
Znesek osnovnega kapitala: 89.958.958,47 EUR (devetinosemdeset milijonov).</p>`;

export async function makeSamples(dir) {
  mkdirSync(dir, { recursive: true });
  const browser = await pw.chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1060, height: 400 }, deviceScaleFactor: 1.5 });
  await page.setContent(html);
  await page.screenshot({ path: `${dir}/seznam.png`, fullPage: true });
  await page.pdf({ path: `${dir}/seznam.pdf`, format: 'A4', landscape: true });
  await browser.close();
}
export { pw };
