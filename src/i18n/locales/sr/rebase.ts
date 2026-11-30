import type { Messages } from '../../index';

export const rebase: Messages['rebase'] = {
  title: 'Interaktivni rebase',
  menu: 'Interaktivni rebase odavde…',
  palette: 'Interaktivni rebase poslednjih commitova…',
  subtitle: {
    one: '{count} commit grane {branch}, primenjen na {base}. Od najnovijeg (gore) do najstarijeg.',
    few: '{count} commita grane {branch}, primenjena na {base}. Od najnovijeg (gore) do najstarijeg.',
    other:
      '{count} commitova grane {branch}, primenjenih na {base}. Od najnovijeg (gore) do najstarijeg.',
  },
  root: 'početak istorije',
  actions: {
    pick: 'Zadrži',
    reword: 'Preimenuj',
    squash: 'Spoji (squash)',
    fixup: 'Spoji bez poruke (fixup)',
    drop: 'Obriši',
  },
  action: 'Šta uraditi sa ovim commitom',
  message: 'Poruka commita',
  drag: 'Prevucite za pomeranje',
  moveUp: 'Pomeri gore (noviji)',
  moveDown: 'Pomeri dole (stariji)',
  pushed: 'Već poslat',
  pushedWarning: {
    one: '{count} commit je već poslat: prepisivanje će zahtevati prinudni push (force-with-lease).',
    few: '{count} commita su već poslata: prepisivanje će zahtevati prinudni push (force-with-lease).',
    other:
      '{count} commitova je već poslato: prepisivanje će zahtevati prinudni push (force-with-lease).',
  },
  orphan:
    'Nema starijeg zadržanog commita u koji bi se spojio: zadržite ili pomerite commit ispod.',
  conflict:
    'Commit {sha} „{summary}” se više ne primenjuje na novom mestu. Ništa nije izmenjeno: promenite redosled ili akcije.',
  keys: 'p r s f d: akcija · Alt+↑/↓: pomeri',
  safety:
    'Izračunato bez diranja grane: sve se primenjuje odjednom, ili ništa u slučaju konflikta. ORIG_HEAD čuva prethodnu verziju.',
  apply: 'Primeni',
  done: {
    one: 'Interaktivni rebase završen: {count} commit prepisan',
    few: 'Interaktivni rebase završen: {count} commita prepisana',
    other: 'Interaktivni rebase završen: {count} commitova prepisano',
  },
  forcePush:
    'Već poslati commitovi su prepisani: sledeći push mora biti prinudni (force-with-lease).',
  undoHint: 'Prethodna verzija ostaje dostupna kao ORIG_HEAD.',
  unchanged: 'Nema šta da se prepiše: isti redosled i poruke.',
  failed: 'Interaktivni rebase nije uspeo',
};
