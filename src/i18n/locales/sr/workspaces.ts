import type { Messages } from '../../index';

export const workspaces: Messages['workspaces'] = {
  title: 'Radni prostori',
  description: 'Folderi u kojima se traže vaši repozitorijumi, na početnoj strani i u paleti.',
  add: 'Dodaj radni prostor…',
  pickTitle: 'Izaberite folder sa repozitorijumima',
  empty: 'Nema radnih prostora',
  emptyHint:
    'Dodajte folder u kojem držite repozitorijume: Gitsune ih pronalazi i prikazuje prema strukturi foldera.',
  scanning: 'Traženje repozitorijuma…',
  repos: {
    one: '{count} repozitorijum',
    few: '{count} repozitorijuma',
    other: '{count} repozitorijuma',
  },
  changes: { one: '{count} izmena', few: '{count} izmene', other: '{count} izmena' },
  truncated: 'Pretraga je zaustavljena posle {count} repozitorijuma: izaberite uži folder.',
  alreadyAdded: 'Ovaj radni prostor je već dodat.',
  added: '{name}: {repos}',
  scanFailed: 'Pretraga nije uspela',
  refresh: 'Osveži',
  refreshAll: 'Osveži sve radne prostore',
  remove: 'Ukloni radni prostor',
  removeTitle: 'Ukloniti „{name}”?',
  removeMessage:
    'Folder se ne briše: samo se više neće prikazivati u Gitsune-u. Pravila ovog radnog prostora se uklanjaju.',
  filter: 'Filtriraj repozitorijume',
  noMatch: 'Nijedan repozitorijum ne odgovara',
  rootRepo: 'koren',
  open: 'Otvori',
  openFolder: 'Otvori folder',
  copyPath: 'Kopiraj putanju',
  copied: 'Putanja je kopirana',
  pin: 'Zakači među nedavne',
  openAll: 'Otvori {count} repozitorijuma u grupi kartica',
  expandAll: 'Raširi sve',
  collapseAll: 'Skupi sve',
};
