import type { Messages } from '../../index';

export const labels: Messages['labels'] = {
  title: 'Oznake',
  newLabel: 'Nova oznaka…',
  newTitle: 'Nova oznaka',
  editTitle: 'Izmeni oznaku',
  name: 'Naziv',
  namePlaceholder: 'Lično, Posao, Klijent…',
  color: 'Boja',
  create: 'Napravi',
  save: 'Sačuvaj',
  edit: 'Izmeni…',
  delete: 'Obriši',
  exists: 'Oznaka sa ovim nazivom već postoji',
  filter: 'Filtriraj po oznaci',
  filterAll: 'Svi repozitorijumi',
  filterHint: 'Repozitorijumi sa bar jednom od izabranih oznaka',
  noMatch: 'Nijedan repozitorijum nema ove oznake.',
  settingsDesc:
    'Oznake za razvrstavanje repozitorijuma (početna, brzo otvaranje, kartice). Ostaju u Gitsune-u: Git tagovi nisu obuhvaćeni.',
  none: 'Još nema oznaka: dodajte ih ovde ili iz menija repozitorijuma (desni klik).',
  add: 'Dodaj oznaku',
  used: {
    one: '{count} repozitorijum',
    few: '{count} repozitorijuma',
    other: '{count} repozitorijuma',
  },
  deleteTitle: 'Obrisati oznaku „{name}“?',
  deleteMessage: {
    one: 'Biće uklonjena sa {count} repozitorijuma. Sami repozitorijumi se ne menjaju.',
    few: 'Biće uklonjena sa {count} repozitorijuma. Sami repozitorijumi se ne menjaju.',
    other: 'Biće uklonjena sa {count} repozitorijuma. Sami repozitorijumi se ne menjaju.',
  },
  quickOpenHint: '#oznaka za filtriranje',
};
