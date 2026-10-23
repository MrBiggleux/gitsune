import type { Messages } from '../../index';

/** Deljeni izvori: hookovi i skillovi tima (Git repozitorijum ili folder). */
export const sources: Messages['sources'] = {
  section: 'Deljeni izvori',
  intro:
    'Git repozitorijum ili folder (uključujući mrežni deo) koji celom timu daje hookove i skillove. Gitsune čuva lokalnu kopiju i ažurira je.',
  add: 'Dodaj izvor',
  checkAll: 'Proveri sve',
  checking: 'Provera…',
  checkEvery: 'Provera ažuriranja',
  checkEveryDesc: 'Pri pokretanju, pa u ovom razmaku; „Proveri” to radi na zahtev.',
  hours: {
    '0': 'Samo pri pokretanju',
    '1': 'Svakog sata',
    '3': 'Na svaka 3 sata',
    '6': 'Na svakih 6 sati',
    '12': 'Na svakih 12 sati',
    '24': 'Jednom dnevno',
  },
  emptyTitle: 'Nema deljenih izvora',
  emptyBody:
    'Dodajte repozitorijum ili folder u kome tim čuva hookove i skillove. Očekivana struktura:',
  emptyTree: `tim-skills/
├─ gitsune-pack.json        (opciono: naziv, verzija)
├─ hooks/
│  ├─ commit-msg
│  └─ pre-push
├─ skills/
│  └─ pregled-koda/
│     └─ SKILL.md
└─ instructions/            (uskoro)`,
  kind: { git: 'Git repozitorijum', folder: 'Folder' },
  form: {
    title: 'Novi izvor',
    kind: 'Vrsta',
    url: 'URL repozitorijuma',
    urlPlaceholder: 'https://github.com/tim/skills.git',
    folder: 'Folder',
    folderPlaceholder: 'C:\\Deljeno\\skills, \\\\server\\deo\\skills ili /srv/skills',
    pickFolder: 'Izaberi folder',
    name: 'Naziv (opciono)',
    channel: 'Praćena verzija',
    branch: 'Grana (prazno: podrazumevana grana)',
    account: 'Nalog',
    policy: 'Ažuriranja',
    policyDefault: 'Prema sadržaju (predloži ako ima hookova)',
    submit: 'Dodaj',
    adding: 'Instaliranje…',
    cancel: 'Otkaži',
  },
  channel: {
    stable: 'Stabilna (poslednji tag vX.Y.Z)',
    continuous: 'Kontinuirana (vrh grane)',
    stableShort: 'stabilna',
    continuousShort: 'kontinuirana',
  },
  policy: {
    auto: 'Automatska',
    prompt: 'Predložena',
    autoDesc: 'Primenjuju se čim se pronađu.',
    promptDesc: 'Prijavljuju se: pročitate izmene, pa „Ažuriraj”.',
  },
  signedTags: 'Zahtevaj potpisane tagove',
  signedTagsSoon: 'Još nije podržano: potpisi tagova se ne proveravaju.',
  status: {
    'up-to-date': 'Ažurno',
    'update-available': 'Dostupno ažuriranje',
    error: 'Greška',
    conflict: 'Konflikt',
    'not-installed': 'Nije instaliran',
  },
  version: 'Verzija {version}',
  noVersion: 'Nijedna verzija nije instalirana',
  lastCheck: 'Provereno {time}',
  neverChecked: 'Nikad provereno',
  available: '{version} dostupna',
  changelog: 'Izmene',
  changelogEmpty: 'Sadržaj foldera je izmenjen.',
  changelogMore: 'i druge izmene…',
  check: 'Proveri',
  update: 'Ažuriraj',
  updateTo: 'Ažuriraj na {version}',
  rollback: 'Vrati na {version}',
  remove: 'Ukloni',
  removeTitle: 'Ukloniti izvor „{name}”?',
  removeMessage:
    'Briše se njegova lokalna kopija i skillovi koje je Gitsune za njega postavio. Folderi koje Gitsune nije napravio ostaju netaknuti.',
  settings: 'Podešavanja',
  content: 'Sadržaj',
  hooksTitle: 'Hookovi',
  hooksNone: 'Nema hookova',
  useHooks: 'Koristi kao globalne hookove',
  usedHooks: 'Globalni hookovi Gitsune-a',
  stopHooks: 'Ne koristi više',
  useHooksDone: 'Hookovi izvora „{name}” su sada globalni hookovi',
  skillsTitle: 'Skillovi',
  skillsNone: 'Nema skillova',
  skillInclude: 'Postavi skill „{name}”',
  instructions: '{count} fajl(ova) sa uputstvima (uskoro podržano)',
  targetsTitle: 'Postavi u',
  targetsDesc:
    'Folderi korisnika: ovi skillovi važe u svim repozitorijumima. Veza (ili spoj na Windowsu), inače kopija.',
  target: {
    claude: 'Claude',
    copilot: 'GitHub Copilot',
  },
  deploy: {
    ok: 'Postavljen',
    modified: 'Kopija izmenjena na licu mesta',
    kept: 'Kopija zadržana (više se ne ažurira)',
    foreign: 'Folder „{skill}” već postoji u {dir}: Gitsune ga nije napravio, pa ostaje netaknut.',
    orphan: 'Uklonjen iz izvora, ali je kopija izmenjena: ostavljena na mestu.',
    failed: 'Postavljanje nije uspelo',
    keepMine: 'Zadrži moju',
    replace: 'Zameni',
    mode: { link: 'veza', junction: 'spoj', copy: 'kopija' },
  },
  failed: {
    add: 'Izvor nije moguće dodati',
    check: 'Provera izvora „{name}” nije uspela',
    update: 'Ažuriranje izvora „{name}” nije uspelo',
    action: 'Radnja nad izvorom nije uspela',
  },
  notify: {
    available: '„{name}”: dostupna je {version}',
    applied: '„{name}” ažuriran na {version}',
    upToDate: 'Deljeni izvori su ažurni',
    added: 'Izvor „{name}” je dodat',
  },
  globalSkills: 'Globalni skillovi (svi repozitorijumi): {names}',
  globalSkillsHint: 'Postavljeni iz deljenih izvora (Podešavanja › Deljeni izvori).',
  hooksFromSource: 'Hookovi iz deljenog izvora',
  hooksFromSourceNone: 'Nema izvora sa hookovima',
  hooksFromSourceHint:
    'Globalni folder pokazuje na lokalnu kopiju izvora: ažuriranje izvora ažurira hookove.',
};
