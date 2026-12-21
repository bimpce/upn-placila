import { useState } from 'react';
import { formatCents, parseAmount } from '../core/amount';
import { formatIban } from '../core/iban';
import type { UpnCode } from '../core/qr';
import type { Batch } from '../storage';
import type { Tab } from './App';
import { download, QrCanvas, qrPng } from './util';

interface Props {
  batch: Batch;
  codes: UpnCode[];
  busy: boolean;
  setBatch: (b: Batch) => void;
  go: (t: Tab) => void;
}

export function PayView({ batch, codes, busy, setBatch, go }: Props) {
  const [chosen, setChosen] = useState<number>();
  const [note, setNote] = useState('');
  if (busy) return <p className="box">Ustvarjam in preverjam kode …</p>;
  if (!codes.length)
    return (
      <section>
        <h2>Plačevanje</h2>
        <p>Ni potrjenih kod.</p>
        <button onClick={() => go('preveri')}>Na preverjanje</button>
      </section>
    );

  const firstUnpaid = codes.findIndex((c) => !batch.paid[c.id]);
  const index = Math.min(chosen ?? Math.max(firstUnpaid, 0), codes.length - 1);
  const code = codes[index];
  const item = batch.items.find((i) => i.id === code.id)!;
  if (!item) return null;
  const paid = !!batch.paid[code.id];
  const done = codes.filter((c) => batch.paid[c.id]).length;
  const amount = formatCents(parseAmount(item.amount).cents!);
  const show = (i: number) => (setNote(''), setChosen(i));

  const toggle = () => {
    setBatch({ ...batch, paid: { ...batch.paid, [code.id]: !paid } });
    // Po oznaki skoči na naslednjo neplačano.
    const next = [...codes.keys()].map((k) => (index + 1 + k) % codes.length).find((i) => i !== index && !batch.paid[codes[i].id]);
    show(!paid && next !== undefined ? next : index);
  };

  const share = async () => {
    const file = new File([await qrPng(code.matrix)], `upn-${index + 1}.png`, { type: 'image/png' });
    try {
      if (navigator.canShare?.({ files: [file] })) await navigator.share({ files: [file] });
      else download(file, file.name, file.type);
    } catch (e) {
      if ((e as Error).name !== 'AbortError') download(file, file.name, file.type);
    }
  };

  const row = (label: string, value: string, copy = value) => (
    <div className="pay-row">
      <small>{label}</small>
      <span>{value}</span>
      <button
        className="link"
        onClick={() => navigator.clipboard.writeText(copy).then(() => setNote(`Kopirano: ${label}`), () => setNote('Kopiranje ni uspelo.'))}
      >
        Kopiraj
      </button>
    </div>
  );

  return (
    <section className="pay">
      <p>
        Koda {index + 1} od {codes.length} · plačanih {done}
      </p>
      {done === codes.length && <p className="box ok">Vse postavke so označene kot plačane.</p>}
      <h2>{item.name}</h2>
      <p className="amount">{amount} EUR</p>
      <div className={paid ? 'qr-wrap paid' : 'qr-wrap'}>
        <QrCanvas matrix={code.matrix} label={`UPN QR koda za ${item.name}`} />
        {paid && <span>PLAČANO</span>}
      </div>
      <div className="actions">
        <button disabled={index === 0} onClick={() => show(index - 1)}>
          ‹ Prejšnja
        </button>
        <button className="primary" onClick={toggle}>
          {paid ? 'Prekliči »plačano«' : 'Označi kot plačano'}
        </button>
        <button disabled={index === codes.length - 1} onClick={() => show(index + 1)}>
          Naslednja ›
        </button>
      </div>
      <button onClick={share}>Shrani ali deli sliko kode</button>
      {row('IBAN', formatIban(item.iban), item.iban.replace(/\s+/g, ''))}
      {row('Sklic', item.reference)}
      {row('Znesek', `${amount} EUR`, amount)}
      {row('Namen', `${item.purposeCode} ${item.purpose}`, item.purpose)}
      <p aria-live="polite">{note}</p>
      <p className="hint">Kode na zaslonu tega telefona s kamero istega telefona ne morete skenirati. Shranite sliko in jo odprite v mobilni banki (če to omogoča) ali kode prikažite na drugem zaslonu.</p>
    </section>
  );
}
