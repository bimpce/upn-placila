import { useState } from 'react';
import { parseBackup, type Backup } from '../core/backup';
import { emptySettings, type Payer, type Recipient, type Settings } from '../core/types';
import { payerErrors } from '../core/validate';
import { clearAll, type Batch } from '../storage';
import { emptyBatch } from './App';
import { download, today } from './util';

interface Props {
  settings: Settings;
  setSettings: (s: Settings) => void;
  directory: Recipient[];
  setDirectory: (d: Recipient[]) => void;
  batch: Batch;
  setBatch: (b: Batch) => void;
}

export function SettingsView({ settings, setSettings, directory, setDirectory, batch, setBatch }: Props) {
  const [message, setMessage] = useState('');
  const field = (key: keyof Payer, label: string) => (
    <label>
      {label}
      <input value={settings.payer[key]} onChange={(e) => setSettings({ ...settings, payer: { ...settings.payer, [key]: e.target.value } })} />
    </label>
  );

  const exportBackup = () => {
    const data: Backup = {
      app: 'upn-placila',
      settings,
      directory,
      items: batch.items.map(({ box: _, ...item }) => item),
      paid: batch.paid,
    };
    download(JSON.stringify(data, null, 2), `upn-kopija-${today()}.json`, 'application/json');
  };

  const importBackup = async (file: File) => {
    try {
      const data = parseBackup(await file.text());
      if (!confirm('Kopija bo zamenjala nastavitve, imenik in trenutni seznam. Nadaljujem?')) return;
      setSettings(data.settings);
      setDirectory(data.directory);
      setBatch({ ...emptyBatch(), items: data.items, paid: data.paid });
      setMessage('Kopija je uvožena. Seznam znova preverite in potrdite.');
    } catch (e) {
      setMessage(`Uvoz ni uspel: ${(e as Error).message}`);
    }
  };

  const wipe = async () => {
    if (!confirm('Izbrišem vse podatke aplikacije na tej napravi?')) return;
    await clearAll();
    setSettings(emptySettings());
    setDirectory([]);
    setBatch(emptyBatch());
    setMessage('Podatki so izbrisani.');
  };

  return (
    <section>
      <h2>Plačnik</h2>
      <div className="grid">
        {field('name', 'Ime in priimek')}
        {field('street', 'Ulica in št.')}
        {field('city', 'Pošta in kraj')}
        {field('iban', 'Vaš IBAN (neobvezno)')}
      </div>
      <ul className="issues">
        {payerErrors(settings.payer).map((e) => (
          <li key={e} className="error">
            {e}
          </li>
        ))}
      </ul>
      <h2>Privzeto za nove postavke</h2>
      <div className="grid">
        <label>
          Koda namena
          <input maxLength={4} value={settings.defaultPurposeCode} onChange={(e) => setSettings({ ...settings, defaultPurposeCode: e.target.value.toUpperCase() })} />
        </label>
        <label>
          Namen plačila
          <input maxLength={42} value={settings.defaultPurpose} onChange={(e) => setSettings({ ...settings, defaultPurpose: e.target.value })} />
        </label>
      </div>
      <h2>Varnostna kopija in prenos na drugo napravo</h2>
      <p>Datoteka vsebuje vaše podatke v berljivi obliki. Shranite jo na varno mesto.</p>
      <div className="actions">
        <button onClick={exportBackup}>Izvozi kopijo</button>
        <label className="button">
          Uvozi kopijo
          <input
            type="file"
            accept="application/json,.json"
            hidden
            onChange={(e) => {
              const f = e.target.files?.[0];
              e.target.value = '';
              if (f) void importBackup(f);
            }}
          />
        </label>
        <button className="danger" onClick={wipe}>
          Izbriši vse podatke
        </button>
      </div>
      {message && <p className="box">{message}</p>}
    </section>
  );
}
