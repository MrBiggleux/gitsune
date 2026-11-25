import type { Messages } from '../../index';

export const readme: Messages['readme'] = {
  back: 'Nazad na graf',
  title: 'README',
  palette: 'Prikaži README',
  none: 'Ovaj repozitorijum nema README.',
  truncated: 'Fajl je skraćen: prikazan je samo prvi megabajt.',
  backToReadme: 'README',
  refresh: 'Ponovo učitaj',
  openFile: 'Otvori fajl',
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
  onOpen: 'Prikaži README pri otvaranju repozitorijuma',
  onOpenHint:
    'Repozitorijum otvoren u novoj kartici (kloniranje, folder, nedavni, paleta…) prikazuje svoj README, ako ga ima. Već otvorene kartice zadržavaju svoj prikaz.',
};
