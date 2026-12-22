import { useState } from 'react';
import { PURPOSE_MAX, shorten, withPurpose, withShortName } from '../core/compose';
import { applyDirectory, newItem } from '../core/directory';
import { tidyText } from '../core/latin2';
import type { FieldKey, Item, Recipient, Settings } from '../core/types';
import { importFile, type Imported } from '../import';
import type { Batch } from '../storage';
import { emptyBatch, type Tab } from './App';

const LOW = 85;

function toItems(data: Imported, settings: Settings, directory: Recipient[]): Item[] {
  return data.results.flatMap((result, page) =>
    result.rows.map((row) => {
      const doubts: Item['doubts'] = {};
      const check = (key: FieldKey & keyof typeof row.conf) => {
        if (row[key] && row.conf[key] < LOW) doubts[key] = 'Nezanesljivo prebrano, primerjajte s sliko.';
      };
      (['name', 'iban', 'reference', 'amount'] as const).forEach(check);
      if (row.purpose && data.usedOcr) doubts.purpose = 'Prebrano iz slike. Preverite številko pogodbe, črka (npr. G) se lahko prebere kot številka.';
      for (const [key, others] of Object.entries(row.differs ?? {}))
        doubts[key as FieldKey] = others.length
          ? `Branja se razlikujejo (tudi »${others.join('«, »')}«). Primerjajte s sliko.`
          : 'Prebrano le pri delu branj, primerjajte s sliko.';
      // Znesek in sklic SI00 nimata kontrolne številke, zato ju pri prepoznavanju iz slike vedno preverite.
      if (data.usedOcr) {
        doubts.amount ??= 'Prebrano iz slike, primerjajte.';
        if (row.reference.startsWith('SI00')) doubts.reference ??= 'SI00 nima kontrole, primerjajte s sliko.';
      }
      const item = newItem(settings, {
        no: row.no,
        name: tidyText(row.name),
        iban: row.iban,
        reference: row.reference,
        amount: row.amount,
        doubts,
        box: { page, y0: row.y0, y1: row.y1 },
        ...(row.purpose ? { purpose: shorten(row.purpose, PURPOSE_MAX), purposeManual: true } : {}),
      });
      return withPurpose(withShortName(applyDirectory(item, directory)));
    }),
  );
}

interface Props {
  settings: Settings;
  directory: Recipient[];
  batch: Batch;
  setBatch: (b: Batch) => void;
  go: (t: Tab) => void;
}

export function ImportView({ settings, directory, batch, setBatch, go }: Props) {
  const [status, setStatus] = useState('');
  const [error, setError] = useState('');

  const replaceOk = () => !batch.items.length || confirm('Trenutni seznam in oznake »plačano« bodo zamenjani. Nadaljujem?');

  const onFile = async (file: File) => {
    setError('');
    if (!replaceOk()) return;
    setStatus('Odpiram datoteko …');
    try {
      const data = await importFile(file, setStatus);
      const items = toItems(data, settings, directory);
      const total = data.results.map((r) => r.total).filter(Boolean).at(-1);
      setBatch({ ...emptyBatch(), items: items.length ? items : [newItem(settings)], total, pages: data.pages, pageSizes: data.pageSizes });
      if (items.length) go('preveri');
      else setError('Na seznamu ni bilo mogoče prepoznati nobene vrstice. Podatke lahko prepišete ročno: odprite zavihek Preverjanje, izvirnik je prikazan ob tabeli.');
    } catch (e) {
      setError(`Branje ni uspelo: ${(e as Error)?.message ?? e}`);
    } finally {
      setStatus('');
    }
  };

  return (
    <section>
      <h2>Nov seznam obveznosti</h2>
      <p>Stolpci: Zap. št., Naziv prejemnika, Račun prejemnika, Sklic prejemnika, Znesek obveznosti (EUR).</p>
      <div className="actions">
        <label className={`button primary ${status ? 'disabled' : ''}`}>
          Naloži sliko ali PDF
          <input
            type="file"
            accept="application/pdf,image/*"
            hidden
            disabled={!!status}
            onChange={(e) => {
              const f = e.target.files?.[0];
              e.target.value = '';
              if (f) void onFile(f);
            }}
          />
        </label>
        <button
          disabled={!!status}
          onClick={() => {
            if (!replaceOk()) return;
            setBatch({ ...emptyBatch(), items: [newItem(settings, { no: '1' })] });
            go('preveri');
          }}
        >
          Vnesi ročno
        </button>
      </div>
      {status && <p className="box">{status}</p>}
      {error && <p className="box error">{error}</p>}
    </section>
  );
}
