import type { Messages } from '../../index';

export const gitflow: Messages['gitflow'] = {
  on: 'Uključen',
  off: 'Isključen',
  start: 'Započni granu…',
  loadFailed: 'Čitanje Git Flow konfiguracije nije uspelo',
  branchesTitle: 'Stalne grane',
  masterDesc: 'Objavljene verzije: prima release i hotfix grane, sa njihovim tagom.',
  developDesc: 'Integracija tekućeg rada: prima feature, bugfix, release i hotfix grane.',
  missingBranch: 'Grana ne postoji: biće napravljena iz {base}.',
  sameBranches: 'Produkciona i razvojna grana moraju biti različite.',
  prefixesTitle: 'Prefiksi grana',
  finishTitle: 'Završavanje grana',
  keep: 'Zadrži završene grane',
  keepDesc:
    'Inače se grana briše posle merge-a (gitflow.<type>.finish.keep). Može se promeniti pri svakom završetku.',
  tag: 'Taguj release i hotfix grane',
  tagDesc:
    'Poruka taga unapred popunjena pri završetku release ili hotfix grane (gitflow.<type>.finish.notag).',
  active: {
    one: 'Grana u toku ({count})',
    few: 'Grane u toku ({count})',
    other: 'Grana u toku ({count})',
  },
  save: 'Sačuvaj',
  saved: 'Git Flow konfiguracija sačuvana',
  saveFailed: 'Čuvanje Git Flow konfiguracije nije uspelo',
  disable: 'Isključi Git Flow',
  disableTitle: 'Isključiti Git Flow?',
  disableMessage:
    'Konfiguracija gitflow.* se uklanja iz ovog repozitorijuma. Grane (produkciona, razvojna, grane u toku) ostaju netaknute.',
  disabled: 'Git Flow isključen',
  disableFailed: 'Isključivanje Git Flow-a nije uspelo',
  compat: 'gitflow.* u .git/config, kompatibilno sa git flow (AVH)',
};
