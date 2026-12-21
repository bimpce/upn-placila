import { emptySettings, type Item, type Recipient, type Settings } from './types';

export interface Backup {
  app: 'upn-placila';
  settings: Settings;
  directory: Recipient[];
  items: Item[];
  paid: Record<string, boolean>;
}

const str = (v: unknown) => (typeof v === 'string' ? v : '');
const obj = (v: unknown) => (v && typeof v === 'object' ? (v as Record<string, unknown>) : {});
const list = (v: unknown) => (Array.isArray(v) ? v.map(obj) : []);

/** Prebere kopijo in vzame samo znana polja. Uvožen seznam je treba znova potrditi. */
export function parseBackup(json: string): Backup {
  const data = obj(JSON.parse(json));
  if (data.app !== 'upn-placila') throw new Error('To ni varnostna kopija te aplikacije.');
  const s = obj(data.settings);
  const p = obj(s.payer);
  const d = emptySettings();
  return {
    app: 'upn-placila',
    settings: {
      payer: { name: str(p.name), street: str(p.street), city: str(p.city), iban: str(p.iban) },
      defaultPurposeCode: str(s.defaultPurposeCode) || d.defaultPurposeCode,
      onlineLookup: false, // soglasje velja samo na napravi, kjer je bilo dano
    },
    directory: list(data.directory).map((r) => ({
      iban: str(r.iban), name: str(r.name), street: str(r.street), city: str(r.city), purposeCode: str(r.purposeCode),
    })),
    items: list(data.items).map((i) => ({
      id: str(i.id) || crypto.randomUUID(),
      no: str(i.no), name: str(i.name), street: str(i.street), city: str(i.city), iban: str(i.iban),
      reference: str(i.reference), amount: str(i.amount), purposeCode: str(i.purposeCode), purpose: str(i.purpose),
      purposeManual: i.purposeManual === true,
      fullName: str(i.fullName) || undefined,
      doubts: {},
      referenceConfirmed: i.referenceConfirmed === true,
    })),
    paid: Object.fromEntries(Object.entries(obj(data.paid)).map(([k, v]) => [k, v === true])),
  };
}
