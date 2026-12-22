# UPN plačila

Spletna aplikacija (PWA), ki iz seznama plačilnih obveznosti (slika, PDF ali ročni vnos) pripravi
UPN QR kode, Excelovo tabelo in PDF. Vse teče v brskalniku; podatki ostanejo na napravi,
razen naziva prejemnika, če dovolite iskanje naslova na spletu.
Aplikacija ne izvaja plačil.

## Zagon

Potreben je Node.js 22 ali novejši.

```bash
npm install
```

```bash
npm run build
```

```bash
npm run preview
```

Nato odprite http://localhost:4173. Za telefon objavite vsebino mape `dist/` na strežniku s HTTPS
(statične datoteke, brez zaledja); v brskalniku izberite »Dodaj na začetni zaslon«. Po prvem
nalaganju deluje brez povezave.

## Objava na GitHub Pages

Ob vsaki spremembi veje `main` delovni tok `.github/workflows/pages.yml` zažene teste, zgradi
aplikacijo in jo objavi na https://bimpce.github.io/upn-placila/. Enkrat je treba v
**Settings → Pages → Build and deployment → Source** izbrati **GitHub Actions**.

Objavljena je samo koda. Podatki, ki jih vnesete, ostanejo v vašem brskalniku. Shramba brskalnika
je skupna vsem stranem na naslovu `bimpce.github.io`, zato tam ne objavljajte tuje ali neznane kode.

## Uporaba

1. **Nastavitve:** enkrat vnesite ime, ulico in kraj plačnika.
2. **Uvoz:** naložite sliko ali PDF, ali vnesite ročno.
   Poleg seznama v tabeli prebere tudi sporočilo z enim plačilom (»Številka računa«, »Referenčna številka«,
   »Znesek«), tudi s posnetka zaslona v temnem načinu. Namen je besedilo od »hitrega« do »znaša«,
   če ga sporočilo vsebuje.
3. **Preverjanje:** primerjajte z izvirnikom, dopolnite naslove, potrdite. Naziv, daljši od 33 znakov,
   se skrajša in označi. Namen plačila se sestavi iz naziva in sklica (brez »SIxx«), največ 42 znakov.
   Manjkajoče naslove lahko na vašo zahtevo poišče na spletu (GLEIF, OpenStreetMap); pošlje se samo naziv.
4. **Kode in izvoz:** Excel, PDF (3 kode na stran).
5. **Plačevanje:** ena koda naenkrat in oznaka »plačano«.

Imenik in oznake se med napravami ne usklajujejo sami; uporabite izvoz in uvoz kopije v Nastavitvah.

## Preizkusi

```bash
npm test
```

```bash
npm run build && npm run e2e
```

Drugi ukaz potrebuje Playwright s Chromiumom. Vsaka koda se tudi med uporabo dekodira in primerja
z vhodnimi podatki, preden se prikaže.

## Omejitve

- Pravila so povzeta po zahtevah naročnika in javno dostopnih implementacijah standarda ZBS;
  z uradnim dokumentom ZBS niso bila neposredno primerjana.
- Kode niso bile preizkušene z nobeno mobilno banko. Pred prvo uporabo eno skenirajte in preverite podatke.
- Sklica SI00 in znesek nimata kontrolne številke: primerjajte ju z izvirnikom.
- Preverjajo se sklici SI00, SI12, SI99 in RF; drugi modeli zahtevajo vašo potrditev.
- Prepoznavanje slik je bilo preizkušeno le na umetnih vzorcih. Slabe in perspektivno popačene
  fotografije so lahko prebrane napačno; črke izven slovenske abecede (npr. Đ) se lahko izgubijo.
