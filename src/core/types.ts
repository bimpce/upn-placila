export interface Payer {
  name: string;
  street: string;
  city: string;
  iban: string;
}

export interface Settings {
  payer: Payer;
  defaultPurposeCode: string;
  /** Soglasje za iskanje naslovov na spletu. */
  onlineLookup: boolean;
}

export interface Recipient {
  iban: string;
  name: string;
  street: string;
  city: string;
  purposeCode: string;
}

export type FieldKey = 'name' | 'street' | 'city' | 'iban' | 'reference' | 'amount' | 'purposeCode' | 'purpose';

export interface Item {
  id: string;
  no: string;
  name: string;
  street: string;
  city: string;
  iban: string;
  reference: string;
  amount: string;
  purposeCode: string;
  purpose: string;
  /** Uporabnik je namen vpisal sam; sicer se sestavi iz naziva in sklica. */
  purposeManual?: boolean;
  /** Celoten naziv, če je bil skrajšan. */
  fullName?: string;
  /** Polja, ki jih je prepoznavanje prebralo z nizko zanesljivostjo ali jih je treba preveriti. */
  doubts: Partial<Record<FieldKey, string>>;
  /** Uporabnik potrdil sklic modela, ki ga ne preverjamo. */
  referenceConfirmed: boolean;
  /** Položaj vrstice na izvirniku. */
  box?: { page: number; y0: number; y1: number };
}

export const emptySettings = (): Settings => ({
  payer: { name: '', street: '', city: '', iban: '' },
  defaultPurposeCode: 'OTHR',
  onlineLookup: false,
});
