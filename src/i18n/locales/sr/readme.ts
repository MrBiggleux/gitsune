import type { Messages } from '../../index';

export const readme: Messages['readme'] = {
  palette: 'Prikaži README',
  none: 'Ovaj repozitorijum nema README.',
  truncated: 'Fajl je skraćen: prikazan je samo prvi megabajt.',
  backToReadme: 'README',
  refresh: 'Ponovo učitaj',
  openFile: 'Otvori fajl',
  close: 'Zatvori',
  copy: 'Kopiraj',
  run: 'Pokreni',
  runHint: 'Pokreni u terminalu, u korenu repozitorijuma (posle potvrde)',
  runTitle: 'Pokretanje komande iz README-a',
  runLead:
    'Komanda iz {file}, za pokretanje u terminalu otvorenom u korenu repozitorijuma. Možete je izmeniti pre pokretanja.',
  runConfirm: 'Pokreni…',
  placeholders: 'Vrednosti koje treba zameniti pre pokretanja: {values}.',
  terminal: 'Terminal',
  defaultTerminal: 'Podrazumevani terminal',
  otherShell: 'Ovaj blok je napisan za {language}: u drugom shell-u neke linije možda neće raditi.',
  trust:
    'Očekivani shell: {shell}. Ova komanda dolazi iz repozitorijuma: Gitsune će pre pokretanja prikazati njen tačan tekst u sistemskoj potvrdi.',
  shells: {
    posix: 'sh / bash',
    powershell: 'PowerShell',
    cmd: 'Komandna linija (cmd)',
  },
  started: 'Komanda je pokrenuta u terminalu',
  failed: 'Pokretanje nije uspelo',
  afterClone: 'Prikaži README posle kloniranja',
  afterCloneHint:
    'Klonirani repozitorijum se otvara na svom README-u (prikazanom kao kod hostinga), ako ga ima.',
};
