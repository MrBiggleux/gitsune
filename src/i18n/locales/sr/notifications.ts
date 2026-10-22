import type { Messages } from '../../index';

export const notifications: Messages['notifications'] = {
  title: 'Obaveštenja',
  openUnread: { one: '{count} nepročitano obaveštenje', other: '{count} nepročitanih obaveštenja' },
  all: 'Sva',
  errors: 'Greške',
  markRead: 'Označi sve kao pročitano',
  clear: 'Obriši istoriju',
  empty:
    'Još nema obaveštenja. Ovde će se prikazivati rezultati Git operacija, greške i upozorenja Gitsune-a.',
  emptyErrors: 'Nema grešaka. Sve je u redu.',
  copy: 'Kopiraj poruku',
  remove: 'Ukloni',
  showDetail: 'Prikaži detalje',
  hideDetail: 'Sakrij detalje',
  repeated: { one: '{count} put', other: '{count} puta' },
  unexpected: 'Neočekivana greška interfejsa',
  openRepo: 'Idi na karticu {name}',
  openLogs: 'Otvori fasciklu dnevnika',
  logsDemo: 'U demo režimu nema datoteka dnevnika (pogledajte konzolu pregledača).',
  logsTitle: 'Dnevnik aplikacije',
  logsDesc:
    'Greške Gitsune-a se upisuju i u datoteke (po 1 MB, čuva se 5 najnovijih), bez tokena i lozinki: korisno za razumevanje ili prijavu problema.',
};
