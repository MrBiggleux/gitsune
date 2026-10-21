import type { Messages } from '../../index';

export const gitignore: Messages['gitignore'] = {
  menu: {
    add: 'Dodaj u .gitignore',
    folder: 'Ignoriši sve fajlove u {dir}',
    extension: 'Ignoriši sve fajlove *.{ext}',
    file: 'Ignoriši {name}',
    custom: 'Prilagođeni šablon…',
  },
  target: 'Fajl',
  targets: {
    gitignore: '.gitignore',
    exclude: '.git/info/exclude',
  },
  targetHints: {
    gitignore: 'U korenu repozitorijuma, deli se sa drugima (treba ga commitovati).',
    exclude: 'Lokalno za ovu kopiju repozitorijuma, nikad se ne deli.',
  },
  dialog: {
    title: 'Dodaj u .gitignore',
    rules: 'Pravila (glob šabloni, jedno po redu)',
    rulesHelp:
      '* : sve osim „/” · ** : bilo koji folderi · / na početku : od korena · / na kraju : samo folderi · ! : ponovo uključi · # : komentar. Git ne podržava regularne izraze.',
    placeholder: '*.log\n/build/\n!zadrzi.log',
    submit: 'Dodaj',
  },
  preview: {
    title: 'Ignorisane stavke',
    noRules: 'Unesite pravila da vidite šta bi ignorisala.',
    empty: 'Nijedna stavka repozitorijuma ne odgovara ovim pravilima.',
    loading: 'Pretraga…',
    count: { one: '{count} stavka', few: '{count} stavke', other: '{count} stavki' },
    files: { one: '{count} fajl', few: '{count} fajla', other: '{count} fajlova' },
    tracked: 'praćen',
    trackedHint: 'Već se prati: Git će ga pratiti dok se ne ukloni iz indeksa.',
    trackedCount: {
      one: 'od toga {count} praćena',
      few: 'od toga {count} praćene',
      other: 'od toga {count} praćenih',
    },
    untrack: {
      one: 'Ukloni praćenu stavku iz indeksa (git rm --cached)',
      few: 'Ukloni {count} praćene stavke iz indeksa (git rm --cached)',
      other: 'Ukloni {count} praćenih stavki iz indeksa (git rm --cached)',
    },
    truncated: 'Lista je ograničena na prvih {count} stavki.',
  },
  added: {
    one: '{count} pravilo dodato u {file}',
    few: '{count} pravila dodata u {file}',
    other: '{count} pravila dodato u {file}',
  },
  alreadyThere: 'Ova pravila su već u {file}',
  untracked: 'Uklonjeno iz indeksa: ne zaboravite da commitujete brisanje.',
  failed: 'Upis u {file} nije uspeo',
  settings: {
    section: '.gitignore',
    desc: 'Fajl se menja na disku, bez commita: izmena .gitignore pojaviće se među tekućim izmenama.',
    save: 'Sačuvaj',
    revert: 'Odbaci izmene',
    unsaved: 'Nije sačuvano',
    saved: '{file} sačuvan',
    templates: 'Šabloni',
    templateAdded: 'Šablon „{name}” dodat na kraj',
    lines: { one: '{count} red', few: '{count} reda', other: '{count} redova' },
    loadFailed: 'Čitanje {file} nije uspelo',
  },
};
