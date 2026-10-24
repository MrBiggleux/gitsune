import type { Messages } from '../../index';

/** AI pomoć: podešavanja (dobavljač, model, ključ) i pisanje poruka commit-a. */
export const assist: Messages['assist'] = {
  intro:
    'Gitsune može da piše poruke commit-a i skripte hookova uz Claude, Anthropic-ov model. Ništa se ne šalje dok to ne zatražite: za poruku commit-a, Anthropic-ovom API-ju odlaze samo indeksirani diff i sažeci poslednjih commit-ova, sa vašim ključem; za hook, skripta i vaš zahtev.',
  provider: 'Dobavljač',
  providerDesc: 'Kad je isključena, AI pomoć ništa ne šalje.',
  off: 'Isključeno',
  anthropic: 'Claude (Anthropic)',
  model: 'Model',
  modelDesc:
    'Cena po milion tokena (ulaz / izlaz), koju Anthropic naplaćuje na vaš nalog. Poruka commit-a troši nekoliko hiljada.',
  modelHints: {
    'claude-haiku-5-5': 'Najbrži i najjeftiniji',
    'claude-sonnet-5-5': 'Brz i precizniji',
    'claude-opus-5-5': 'Najsposobniji',
  },
  key: 'API ključ',
  keyDesc: 'Čuva se u privesku ključeva sistema, nikad u fajlu.',
  keySaved: 'Ključ sačuvan u privesku ključeva',
  keyPlaceholder: 'sk-ant-…',
  createKey: 'Napravi ključ',
  save: 'Sačuvaj',
  verify: 'Proveri',
  remove: 'Ukloni ključ',
  verified: 'Ključ je ispravan',
  saved: 'Ključ sačuvan',
  removed: 'Ključ uklonjen',
  checkFailed: 'Ključ nije proveren',
  saveFailed: 'Čuvanje ključa nije uspelo',
  commit: {
    generate: 'Napiši poruku uz AI',
    stop: 'Pisanje u toku: kliknite da zaustavite',
    setup: 'AI pomoć treba podesiti (Podešavanja › AI)',
    nothingStaged: 'Prvo indeksirajte izmene',
    failed: 'Pisanje poruke nije uspelo',
    replaceTitle: 'Zameniti poruku?',
    replaceMessage: 'Već uneta poruka biće zamenjena onom koju predlaže AI.',
    replace: 'Zameni',
    truncated: {
      one: 'Diff je predugačak: {count} fajl je poslat samo kao sažetak ({files})',
      few: 'Diff je predugačak: {count} fajla su poslata samo kao sažetak ({files})',
      other: 'Diff je predugačak: {count} fajlova je poslato samo kao sažetak ({files})',
    },
  },
  hook: {
    open: 'Napiši uz AI',
    title: 'Šta ovaj hook treba da radi?',
    placeholder:
      'Npr. odbij commit ako indeksirani fajl sadrži „console.log“ — ili, za postojeću skriptu: dodaj proveru formata poruke',
    desc: 'Trenutna skripta i vaš zahtev šalju se Claudeu. Njegov predlog zamenjuje sadržaj editora: pregledajte ga pre čuvanja.',
    generate: 'Napiši',
    stop: 'Zaustavi',
    close: 'Zatvori AI pomoć',
    writing: 'Pisanje u toku…',
    proposed: 'Skripta koju predlaže AI: pregledajte je pre čuvanja.',
    undo: 'Vrati prethodnu skriptu',
    failed: 'Pisanje skripte nije uspelo',
    setup: 'AI pomoć još nije podešena (dobavljač i API ključ).',
    openSettings: 'Otvori Podešavanja › AI',
  },
};
