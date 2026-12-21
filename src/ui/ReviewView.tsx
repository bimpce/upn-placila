import { useEffect, useState } from 'react';
import { formatCents, parseAmount } from '../core/amount';
import { newItem } from '../core/directory';
import { compact } from '../core/iban';
import type { FieldKey, Item, Recipient, Settings } from '../core/types';
import type { Issue } from '../core/validate';
import { checkReference } from '../core/reference';
import type { Batch } from '../storage';

interface Props {
  settings: Settings;
  directory: Recipient[];
  batch: Batch;
  issues: Map<string, Issue[]>;
  setItems: (items: Item[], changed?: string) => void;
  confirm: () => void;
  payerMissing: boolean;
}

export function ReviewView({ settings, directory, batch, issues, setItems, confirm, payerMissing }: Props) {
  const [selected, setSelected] = useState<string>();
  const { items } = batch;

  const update = (id: string, patch: Partial<Item>) => setItems(items.map((it) => (it.id === id ? { ...it, ...patch } : it)), id);
  const edit = (it: Item, key: FieldKey, value: string) => {
    const doubts = { ...it.doubts };
    delete doubts[key];
    update(it.id, { [key]: value, doubts, ...(key === 'reference' ? { referenceConfirmed: false } : {}) });
  };
  /** Ob vnosu znanega IBAN dopolni samo prazna polja. */
  const fillFromDirectory = (it: Item) => {
    const hit = directory.find((r) => r.iban === compact(it.iban));
    if (!hit) return;
    const patch = { name: it.name || hit.name, street: it.street || hit.street, city: it.city || hit.city };
    if (patch.name !== it.name || patch.street !== it.street || patch.city !== it.city) update(it.id, patch);
  };

  const input = (it: Item, key: FieldKey, label: string, extra: React.InputHTMLAttributes<HTMLInputElement> = {}) => {
    const error = issues.get(it.id)!.find((i) => i.field === key && i.level === 'error');
    const doubt = it.doubts[key] || issues.get(it.id)!.find((i) => i.field === key && i.level === 'warning')?.text;
    return (
      <input
        aria-label={label}
        placeholder={label}
        title={error?.text ?? doubt ?? label}
        className={`f-${key} ${error ? 'invalid' : doubt ? 'doubt' : ''}`}
        value={it[key]}
        onChange={(e) => edit(it, key, e.target.value)}
        autoComplete="off"
        spellCheck={false}
        {...extra}
      />
    );
  };

  const sum = items.reduce((s, it) => s + (parseAmount(it.amount).cents ?? 0), 0);
  const declared = batch.total ? parseAmount(batch.total).cents : undefined;
  const bad = items.filter((it) => issues.get(it.id)!.some((i) => i.level === 'error')).length;
  const missing = missingNumbers(items);

  return (
    <div className={batch.pages.length ? 'review with-source' : 'review'}>
      {batch.pages.length > 0 && <Source batch={batch} selected={items.find((i) => i.id === selected)} />}
      <section>
        <h2>Preverite podatke</h2>
        {!items.length && <p>Seznam je prazen.</p>}
        {items.map((it, index) => (
          <fieldset key={it.id} className={`item ${it.id === selected ? 'selected' : ''}`} onFocus={() => setSelected(it.id)} onClick={() => setSelected(it.id)}>
            <div className="item-head">
              <b>Postavka {it.no || index + 1}</b>
              <button className="link" onClick={() => setItems(items.filter((x) => x.id !== it.id))}>
                Odstrani
              </button>
            </div>
            <div className="grid">
              <label className="wide">
                Naziv prejemnika <small>{[...it.name.trim()].length}/33</small>
                {input(it, 'name', 'Naziv prejemnika')}
              </label>
              <label>
                Ulica in št.
                {input(it, 'street', 'Ulica prejemnika')}
              </label>
              <label>
                Pošta in kraj
                {input(it, 'city', 'Kraj prejemnika')}
              </label>
              <label>
                Račun prejemnika (IBAN)
                {input(it, 'iban', 'IBAN', { onBlur: () => fillFromDirectory(it) })}
              </label>
              <label>
                Sklic prejemnika
                {input(it, 'reference', 'Sklic')}
              </label>
              <label>
                Znesek (EUR)
                {input(it, 'amount', 'Znesek', { inputMode: 'decimal' })}
              </label>
              <label>
                Koda namena
                {input(it, 'purposeCode', 'Koda namena', { maxLength: 4, onChange: (e) => edit(it, 'purposeCode', e.target.value.toUpperCase()) })}
              </label>
              <label className="wide">
                Namen plačila <small>{[...it.purpose.trim()].length}/42</small>
                {input(it, 'purpose', 'Namen plačila')}
              </label>
            </div>
            {checkReference(it.reference).unverified && (
              <label className="check">
                <input type="checkbox" checked={it.referenceConfirmed} onChange={(e) => update(it.id, { referenceConfirmed: e.target.checked })} />
                Sklic sem primerjal z izvirnikom in je pravilen.
              </label>
            )}
            <ul className="issues">
              {issues.get(it.id)!.map((i, n) => (
                <li key={n} className={i.level}>
                  {i.text}
                </li>
              ))}
              {Object.entries(it.doubts).map(([k, text]) => (
                <li key={k} className="warning">
                  {LABELS[k as FieldKey]}: {text}
                </li>
              ))}
            </ul>
          </fieldset>
        ))}
        <button onClick={() => setItems([...items, newItem(settings, { no: String(items.length + 1) })])}>Dodaj vrstico</button>

        <div className="summary">
          <p>
            Postavk: <b>{items.length}</b> · Vsota: <b>{formatCents(sum)} EUR</b>
          </p>
          {declared !== undefined &&
            (declared === sum ? (
              <p className="ok">Vsota se ujema z vsoto na seznamu.</p>
            ) : (
              <p className="box error">Na seznamu piše skupaj {formatCents(declared)} EUR, v tabeli je {formatCents(sum)} EUR. Preverite zneske in ali manjka vrstica.</p>
            ))}
          {missing.length > 0 && <p className="box error">V zaporedju manjkajo zap. št.: {missing.join(', ')}.</p>}
          {bad > 0 && <p className="box warning">Postavke z napakami ({bad}) ne bodo dobile kode.</p>}
          <button className="primary" disabled={payerMissing || bad === items.length} onClick={confirm}>
            Potrdi in ustvari kode ({items.length - bad})
          </button>
        </div>
      </section>
    </div>
  );
}

const LABELS: Record<FieldKey, string> = {
  name: 'Naziv', street: 'Ulica', city: 'Kraj', iban: 'IBAN', reference: 'Sklic', amount: 'Znesek', purposeCode: 'Koda namena', purpose: 'Namen',
};

function missingNumbers(items: Item[]): number[] {
  const nos = items.map((i) => Number(i.no)).filter((n) => Number.isInteger(n) && n > 0);
  const max = Math.min(Math.max(0, ...nos), 200);
  return Array.from({ length: max }, (_, i) => i + 1).filter((n) => !nos.includes(n));
}

function Source({ batch, selected }: { batch: Batch; selected?: Item }) {
  const [urls, setUrls] = useState<string[]>([]);
  const [zoom, setZoom] = useState(false);
  useEffect(() => {
    const made = batch.pages.map((p) => URL.createObjectURL(p));
    setUrls(made);
    return () => made.forEach((u) => URL.revokeObjectURL(u));
  }, [batch.pages]);

  return (
    <aside>
      <button className="link" onClick={() => setZoom(!zoom)}>
        {zoom ? 'Pomanjšaj izvirnik' : 'Povečaj izvirnik'}
      </button>
      <div className="source">
        <div style={{ width: zoom ? '220%' : '100%' }}>
          {urls.map((url, page) => {
            const box = selected?.box?.page === page ? selected.box : undefined;
            const h = batch.pageSizes[page]?.height;
            return (
              <div key={url} className="page">
                <img src={url} alt={`Izvirnik, stran ${page + 1}`} />
                {box && h && <span className="highlight" style={{ top: `${(box.y0 / h) * 100 - 0.4}%`, height: `${((box.y1 - box.y0) / h) * 100 + 0.8}%` }} />}
              </div>
            );
          })}
        </div>
      </div>
    </aside>
  );
}
