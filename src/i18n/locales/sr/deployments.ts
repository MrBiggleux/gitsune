import type { Messages } from '../../index';

export const deployments: Messages['deployments'] = {
  title: 'Raspoređivanja',
  back: 'Nazad na početnu',
  open: 'Rasporedi izvore…',
  openHint: 'Timske veštine, uputstva i hookovi po radnom prostoru',
  palette: 'Raspoređivanja deljenih izvora',
  settingsLink: 'Upravljaj raspoređivanjima po radnom prostoru',
  source: 'Izvor',
  layoutTree: 'Stablo',
  layoutMatrix: 'Pregled',
  noSource: 'Nijedan deljeni izvor nije instaliran',
  noSourceBody:
    'Dodajte izvor (Git repozitorijum ili timski folder) u podešavanjima: njegove veštine, uputstva i hookovi zatim mogu da se rasporede u vaše radne prostore.',
  openSettings: 'Otvori podešavanja izvora',
  noItems: 'Ovaj izvor nema ništa za raspoređivanje u repozitorijum.',
  noRepos: 'Nema repozitorijuma',
  noReposBody:
    'Dodajte radni prostor na početnoj strani ili otvorite repozitorijum: pojaviće se ovde.',
  outside: 'Repozitorijumi van radnih prostora',
  filter: 'Filtriraj repozitorijume',
  includeAll: 'Rasporedi u sve repozitorijume prostora „{name}”',
  include: 'Uključi ovaj repozitorijum',
  itemsCount: {
    one: '{count} izabrana stavka',
    few: '{count} izabrane stavke',
    other: '{count} izabranih stavki',
  },
  excluded: 'isključen',
  pendingHint: 'Izmene za primenu',
  pendingBadge: {
    one: '{count} repozitorijum ima raspoređivanja na čekanju (ništa se ne primenjuje bez vas)',
    few: '{count} repozitorijuma imaju raspoređivanja na čekanju (ništa se ne primenjuje bez vas)',
    other: '{count} repozitorijuma ima raspoređivanja na čekanju (ništa se ne primenjuje bez vas)',
  },
  selectHint: 'Izaberite radni prostor ili repozitorijum sa liste.',
  workspaceScope: {
    one: 'Važi za {count} repozitorijum prostora i za one koji budu dodati.',
    few: 'Važi za {count} repozitorijuma prostora i za one koji budu dodati.',
    other: 'Važi za {count} repozitorijuma prostora i za one koji budu dodati.',
  },
  soloScope: 'Repozitorijum van radnog prostora: pravilo važi samo za njega.',
  inWorkspace: 'Prostor {name}',
  repoInherits: 'Nasleđuje od svog prostora: označite ili poništite stavku da napravite izuzetak.',
  repoExcluded: 'Isključen: pravila ovde ništa ne raspoređuju.',
  reset: 'Vrati nasleđeno',
  tags: { inherited: 'nasleđeno', added: 'dodato ovde', removed: 'uklonjeno ovde' },
  optionsInherited:
    'Podešavanja prostora: veštine za {targets}, uputstva u {instructions}, režim {mode}.',
  modeForced: '{target}: uvek u ovom režimu, bez obzira na izbor iznad.',
  matrix: {
    workspaceCell: 'Za sve repozitorijume prostora',
    chosen: 'izabrano za prostor',
    inherited: 'nasleđeno',
    added: 'dodato u repozitorijum',
    removed: 'uklonjeno iz repozitorijuma',
    excluded: 'repozitorijum isključen',
    none: 'nije raspoređeno',
  },
  plan: {
    title: 'Plan',
    thisRepo: 'Za primenu u ovom repozitorijumu',
    empty: 'Nema izmena: repozitorijumi prate pravila.',
    add: { one: '{count} dodavanje', few: '{count} dodavanja', other: '{count} dodavanja' },
    remove: { one: '{count} uklanjanje', few: '{count} uklanjanja', other: '{count} uklanjanja' },
    keptCount: {
      one: '{count} izmenjena stavka ostavljena na mestu',
      few: '{count} izmenjene stavke ostavljene na mestu',
      other: '{count} izmenjenih stavki ostavljeno na mestu',
    },
    kept: 'izmenjeno u repozitorijumu: ostavljeno na mestu',
    keptHint:
      'Izmenjeno u repozitorijumu posle raspoređivanja: Gitsune ga ne uklanja. Rešite to na stranici „AI asistenti” repozitorijuma.',
    errors: {
      one: '{count} nečitljiv repozitorijum',
      few: '{count} nečitljiva repozitorijuma',
      other: '{count} nečitljivih repozitorijuma',
    },
    onBranch: 'Na novoj grani',
    onBranchHint:
      'Deljene datoteke se upisuju na {name}, napravljenu u svakom repozitorijumu (ili ponovo korišćenu ako već postoji), i čekaju commit.',
    commitHint: 'Deljene datoteke se upisuju na trenutnu granu i čekaju commit.',
    apply: {
      one: 'Primeni na {count} repozitorijum',
      few: 'Primeni na {count} repozitorijuma',
      other: 'Primeni na {count} repozitorijuma',
    },
  },
  reposCount: {
    one: '{count} repozitorijum',
    few: '{count} repozitorijuma',
    other: '{count} repozitorijuma',
  },
  applied: 'Raspoređivanja primenjena u {repos} (+{added}, −{removed})',
  appliedWithErrors: {
    one: '{count} operacija raspoređivanja nije uspela',
    few: '{count} operacije raspoređivanja nisu uspele',
    other: '{count} operacija raspoređivanja nije uspelo',
  },
  applyFailed: 'Primena raspoređivanja nije uspela',
  saveFailed: 'Čuvanje pravila nije uspelo',
  repoPage: {
    origin: 'Poreklo',
    byRule: 'Postavljeno pravilom raspoređivanja',
    manual: 'Raspoređeno ručno',
    state: {
      inherited: 'Nasleđeno od prostora {name}',
      added: 'Dodato za ovaj repozitorijum (prostor {name})',
      removed: 'Uklonjeno za ovaj repozitorijum (prostor {name})',
      excluded: 'Repozitorijum isključen iz prostora {name}',
      absent: 'Prostor {name} ga više ne traži',
    },
    solo: 'Pravilo samo za ovaj repozitorijum',
    noRule: 'Nijedno pravilo više ne pokriva ovaj repozitorijum',
    replayHint:
      'Nije dovoljno ukloniti ga ovde: sledeće „Primeni” u prikazu Raspoređivanja će ga vratiti, osim ako napravite izuzetak za ovaj repozitorijum (poništite stavku ili isključite repozitorijum).',
    notWantedHint:
      'Pravilo ga ovde više ne traži: sledeće „Primeni” u prikazu Raspoređivanja će ga ukloniti, osim ako je izmenjen u repozitorijumu.',
    noRuleHint:
      'Ostaje na mestu dok ga ne uklonite; uzrok može biti i uklonjen ili još nepregledan prostor.',
    openView: 'Otvori u Raspoređivanjima',
  },
};
