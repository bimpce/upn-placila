import { compact, formatIban, ibanError } from '../core/iban';
import type { Recipient } from '../core/types';

export function DirectoryView({ directory, setDirectory }: { directory: Recipient[]; setDirectory: (d: Recipient[]) => void }) {
  const set = (i: number, patch: Partial<Recipient>) => setDirectory(directory.map((r, n) => (n === i ? { ...r, ...patch } : r)));
  return (
    <section>
      <h2>Imenik prejemnikov</h2>
      <p>Prejemniki se shranijo ob potrditvi seznama in se ob naslednjem uvozu dopolnijo po IBAN.</p>
      {!directory.length && <p>Imenik je še prazen.</p>}
      {directory.map((r, i) => (
        <fieldset key={i} className="item">
          <div className="grid">
            <label className="wide">
              Naziv
              <input value={r.name} onChange={(e) => set(i, { name: e.target.value })} />
            </label>
            <label>
              Ulica in št.
              <input value={r.street} onChange={(e) => set(i, { street: e.target.value })} />
            </label>
            <label>
              Pošta in kraj
              <input value={r.city} onChange={(e) => set(i, { city: e.target.value })} />
            </label>
            <label>
              IBAN
              <input
                value={formatIban(r.iban)}
                className={ibanError(r.iban) ? 'invalid' : ''}
                title={ibanError(r.iban) ?? ''}
                onChange={(e) => set(i, { iban: compact(e.target.value) })}
              />
            </label>
            <label>
              Privzeti namen
              <input value={r.purpose} onChange={(e) => set(i, { purpose: e.target.value })} />
            </label>
          </div>
          <button className="link" onClick={() => confirm(`Izbrišem »${r.name}«?`) && setDirectory(directory.filter((_, n) => n !== i))}>
            Izbriši
          </button>
        </fieldset>
      ))}
      <button onClick={() => setDirectory([...directory, { iban: '', name: '', street: '', city: '', purpose: '', purposeCode: 'OTHR' }])}>Dodaj prejemnika</button>
    </section>
  );
}
