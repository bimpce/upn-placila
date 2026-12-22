import { useCallback, useEffect, useMemo, useState } from 'react';
import { emptySettings, type Item, type Recipient, type Settings } from '../core/types';
import { allIssues, payerErrors } from '../core/validate';
import { createCode, type UpnCode } from '../core/qr';
import { withPurpose, withShortName } from '../core/compose';
import { updateDirectory } from '../core/directory';
import { load, save, type Batch } from '../storage';
import { ImportView } from './ImportView';
import { ReviewView } from './ReviewView';
import { CodesView } from './CodesView';
import { PayView } from './PayView';
import { DirectoryView } from './DirectoryView';
import { SettingsView } from './SettingsView';

const TABS = { uvoz: 'Uvoz', preveri: 'Preverjanje', kode: 'Kode in izvoz', placaj: 'Plačevanje', imenik: 'Imenik', nastavitve: 'Nastavitve' };
export type Tab = keyof typeof TABS;

export const emptyBatch = (): Batch => ({ items: [], paid: {}, confirmed: false, pages: [], pageSizes: [] });

export function App() {
  const [ready, setReady] = useState(false);
  const [settings, setSettings] = useState<Settings>(emptySettings);
  const [directory, setDirectory] = useState<Recipient[]>([]);
  const [batch, setBatch] = useState<Batch>(emptyBatch);
  const [tab, setTab] = useState<Tab>(() => (location.hash.slice(1) in TABS ? (location.hash.slice(1) as Tab) : 'uvoz'));
  const [codes, setCodes] = useState<UpnCode[]>([]);
  const [codeErrors, setCodeErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [storageError, setStorageError] = useState('');
  const [updated, setUpdated] = useState(false);

  useEffect(() => {
    const sw = navigator.serviceWorker;
    // Ob prvi namestitvi ni prejšnje različice, zato ne opozarjamo.
    if (!sw?.controller) return;
    const changed = () => setUpdated(true);
    sw.addEventListener('controllerchange', changed);
    return () => sw.removeEventListener('controllerchange', changed);
  }, []);

  const failed = useCallback((e: unknown) => setStorageError(`Dostop do shrambe na napravi ni uspel: ${(e as Error)?.message ?? e}`), []);

  useEffect(() => {
    Promise.all([load('settings'), load('directory'), load('batch')])
      .then(([s, d, b]) => {
        if (s) setSettings({ ...emptySettings(), ...s });
        if (d) setDirectory(d);
        // Starejši shranjeni seznami: namen, ki ga je vpisal uporabnik, ostane.
        if (b)
          setBatch({
            ...b,
            items: b.items.map((it) =>
              withPurpose(withShortName({ ...it, purposeManual: it.purposeManual ?? !['', 'Plačilo obveznosti'].includes(it.purpose) })),
            ),
          });
        // Šele po uspešnem branju se sme shranjevati, sicer bi prazno stanje prepisalo podatke.
        setReady(true);
      })
      .catch(failed);
  }, [failed]);

  useEffect(() => void (ready && save('settings', settings).catch(failed)), [ready, settings, failed]);
  useEffect(() => void (ready && save('directory', directory).catch(failed)), [ready, directory, failed]);
  useEffect(() => void (ready && save('batch', batch).catch(failed)), [ready, batch, failed]);

  const go = useCallback((t: Tab) => {
    setTab(t);
    history.replaceState(null, '', `#${t}`);
    scrollTo(0, 0);
  }, []);

  const issues = useMemo(() => allIssues(batch.items, settings.payer), [batch.items, settings.payer]);

  // Kode se vedno ustvarijo iz potrjenih podatkov in se ne shranjujejo.
  const { items, confirmed } = batch;
  useEffect(() => {
    let stale = false;
    setCodes([]);
    setCodeErrors({});
    if (!confirmed) return void setBusy(false);
    setBusy(true);
    (async () => {
      const made: UpnCode[] = [];
      const errors: Record<string, string> = {};
      for (const item of items) {
        try {
          made.push(await createCode(item, settings.payer));
        } catch (e) {
          errors[item.id] = (e as Error).message;
        }
      }
      if (stale) return;
      setCodes(made);
      setCodeErrors(errors);
      setBusy(false);
    })();
    return () => void (stale = true);
  }, [items, confirmed, settings.payer]);

  const confirm = () => {
    const valid = batch.items.filter((it) => !issues.get(it.id)!.some((i) => i.level === 'error'));
    setDirectory((d) => updateDirectory(d, valid));
    setBatch((b) => ({ ...b, confirmed: true }));
    go('kode');
  };

  const setItems = (items: Item[], changed?: string) =>
    setBatch((b) => {
      const paid = { ...b.paid };
      if (changed) delete paid[changed];
      return { ...b, items: items.map(withPurpose), paid, confirmed: false };
    });

  if (!ready) return <p className="pad">{storageError || 'Nalagam …'}</p>;
  const payerMissing = payerErrors(settings.payer).length > 0;

  return (
    <>
      <header>
        <h1>UPN plačila</h1>
        <nav>
          {(Object.keys(TABS) as Tab[]).map((t) => (
            <button key={t} className={t === tab ? 'active' : ''} onClick={() => go(t)}>
              {TABS[t]}
            </button>
          ))}
        </nav>
      </header>
      <main>
        {updated && (
          <p className="box">
            Na voljo je nova različica. <button onClick={() => location.reload()}>Osveži</button>
          </p>
        )}
        {storageError && <p className="box error">{storageError}</p>}
        {payerMissing && tab !== 'nastavitve' && (
          <p className="box warning">
            Za kode manjkajo podatki plačnika. <button onClick={() => go('nastavitve')}>Odpri nastavitve</button>
          </p>
        )}
        {tab === 'uvoz' && <ImportView settings={settings} directory={directory} batch={batch} setBatch={setBatch} go={go} />}
        {tab === 'preveri' && (
          <ReviewView settings={settings} setSettings={setSettings} directory={directory} batch={batch} issues={issues} setItems={setItems} confirm={confirm} openSettings={() => go('nastavitve')} />
        )}
        {tab === 'kode' && <CodesView batch={batch} codes={codes} codeErrors={codeErrors} busy={busy} go={go} />}
        {tab === 'placaj' && <PayView batch={batch} codes={codes} busy={busy} setBatch={setBatch} go={go} />}
        {tab === 'imenik' && <DirectoryView directory={directory} setDirectory={setDirectory} />}
        {tab === 'nastavitve' && (
          <SettingsView
            settings={settings}
            setSettings={setSettings}
            directory={directory}
            setDirectory={setDirectory}
            batch={batch}
            setBatch={setBatch}
          />
        )}
      </main>
      <footer>Podatki ostanejo na tej napravi (razen naziva, če iščete naslov na spletu). Aplikacija ne izvaja plačil; vsakega potrdite v svoji banki. Različica {__BUILD__}.</footer>
    </>
  );
}
