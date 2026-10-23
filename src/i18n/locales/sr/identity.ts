import type { Messages } from '../../index';

export const identity: Messages['identity'] = {
  name: 'Ime',
  email: 'Imejl adresa',
  namePlaceholder: 'Ime Prezime',
  emailPlaceholder: 'ime@primer.rs',
  invalidEmail: 'Neispravna imejl adresa.',
  save: 'Sačuvaj',
  saved: 'Identitet je sačuvan',
  saveFailed: 'Nije moguće sačuvati identitet',
  globalTitle: 'Globalni autor',
  globalDesc:
    'Ime i adresa vaših commitova u svim repozitorijumima (git config --global, upisuje se u ~/.gitconfig).',
  emailHint: 'Na GitHub-u, „noreply” adresa vašeg naloga čuva vašu ličnu adresu privatnom.',
  repoSettings: 'Podešavanja repozitorijuma',
  repoSettingsEllipsis: 'Podešavanja repozitorijuma…',
  groups: {
    access: 'Identitet i pristup',
    git: 'Git',
    ai: 'VI',
  },
  sections: {
    identity: 'Identitet',
    remotes: 'Remote-ovi i nalozi',
    hooks: 'Hookovi',
    gitignore: '.gitignore',
    ai: 'AI asistenti',
  },
  repoTitle: 'Autor commitova',
  commitsAs: 'Commitove u ovom repozitorijumu potpisuje',
  source: {
    local: 'Samo za ovaj repozitorijum',
    global: 'Globalni autor',
    none: 'Nije podešeno',
  },
  override: 'Identitet samo za ovaj repozitorijum',
  overrideDesc:
    'Zamenjuje globalnog autora samo u ovom repozitorijumu (user.name i user.email u .git/config). Korisno za poslovni repozitorijum na ličnom računaru, ili obrnuto.',
  overrideRemoved: 'Ovaj repozitorijum ponovo koristi globalnog autora',
  editGlobal: 'Izmeni globalnog autora…',
  missing: 'Nema Git identiteta: unesite ime i adresu da biste mogli da commitujete.',
  missingShort: 'Nedostaje Git identitet: kliknite da ga podesite',
  commitAs: 'Commit kao',
  change: 'Promeni autora commitova u ovom repozitorijumu',
};
