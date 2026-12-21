import { useState } from 'react';
import { formatCents, parseAmount } from '../core/amount';
import { buildExcel } from '../core/excel';
import { formatIban } from '../core/iban';
import type { UpnCode } from '../core/qr';
import type { Batch } from '../storage';
import type { Tab } from './App';
import { download, QrCanvas, today } from './util';

interface Props {
  batch: Batch;
  codes: UpnCode[];
  codeErrors: Record<string, string>;
  busy: boolean;
  go: (t: Tab) => void;
}

const font = async (name: string) => {
  const res = await fetch(new URL(`vendor/fonts/${name}`, document.baseURI));
  if (!res.ok) throw new Error('Pisave za PDF ni mogoče naložiti.');
  return res.arrayBuffer();
};

export function CodesView({ batch, codes, codeErrors, busy, go }: Props) {
  const [error, setError] = useState('');
  if (!batch.confirmed)
    return (
      <section>
        <h2>Kode</h2>
        <p>Najprej preverite in potrdite podatke.</p>
        <button onClick={() => go('preveri')}>Na preverjanje</button>
      </section>
    );
  const byId = new Map(batch.items.map((i) => [i.id, i]));

  const guard = (fn: () => Promise<void>) => () => {
    setError('');
    fn().catch((e) => setError(`Izvoz ni uspel: ${(e as Error).message}`));
  };
  const excel = guard(async () => {
    const notes = Object.fromEntries(Object.entries(codeErrors).map(([id, e]) => [id, `Brez QR kode: ${e}`]));
    download(await buildExcel(batch.items, batch.paid, notes), `obveznosti-${today()}.xlsx`, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  });
  const pdf = guard(async () => {
    const { buildPdf } = await import('../core/pdf');
    const fonts = { regular: await font('DejaVuSans.ttf'), bold: await font('DejaVuSans-Bold.ttf') };
    const bytes = await buildPdf(codes.map((c) => ({ item: byId.get(c.id)!, matrix: c.matrix })), fonts);
    download(bytes as Uint8Array<ArrayBuffer>, `upn-kode-${today()}.pdf`, 'application/pdf');
  });

  return (
    <section>
      <h2>Kode in izvoz</h2>
      {busy ? (
        <p className="box">Ustvarjam in preverjam kode …</p>
      ) : (
        <p className="ok">
          Ustvarjenih kod: {codes.length}. Vsaka je bila dekodirana in primerjana z vnesenimi podatki.
        </p>
      )}
      {Object.entries(codeErrors).map(([id, e]) => (
        <p key={id} className="box error">
          <b>{byId.get(id)?.name || 'Postavka brez naziva'}</b>: koda ni ustvarjena. {e}
        </p>
      ))}
      <div className="actions">
        <button className="primary" disabled={busy || !codes.length} onClick={() => go('placaj')}>
          Plačuj eno po eno
        </button>
        <button disabled={busy} onClick={excel}>
          Izvozi Excel
        </button>
        <button disabled={busy || !codes.length} onClick={pdf}>
          Izvozi PDF
        </button>
      </div>
      {error && <p className="box error">{error}</p>}
      <div className="cards">
        {codes.map((c) => {
          const it = byId.get(c.id);
          if (!it) return null;
          return (
            <article key={c.id} className="card">
              <QrCanvas matrix={c.matrix} label={`UPN QR koda za ${it.name}`} />
              <b>{it.name}</b>
              <span>
                {it.street}, {it.city}
              </span>
              <span>{formatIban(it.iban)}</span>
              <span>{it.reference}</span>
              <span>
                {it.purposeCode} {it.purpose}
              </span>
              <b>{formatCents(parseAmount(it.amount).cents!)} EUR</b>
            </article>
          );
        })}
      </div>
    </section>
  );
}
