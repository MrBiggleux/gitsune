import type { Messages } from '../../index';

/** Deljeni izvori: hookovi i skillovi tima (Git repozitorijum ili folder). */
export const sources: Messages['sources'] = {
  section: 'Deljeni izvori',
  title: 'Deljeni izvori',
  intro: {
    hooks:
      'Git repozitorijum ili folder (uključujući mrežni deo) koji celom timu daje hookove: repozitorijum namenjen hookovima, ili zajednički repozitorijum za hookove i skillove. Gitsune čuva lokalnu kopiju i ažurira je.',
    skills:
      'Git repozitorijum ili folder (uključujući mrežni deo) koji celom timu daje skillove: repozitorijum namenjen skillovima, ili zajednički repozitorijum za hookove i skillove. Gitsune čuva lokalnu kopiju, ažurira je i raspoređuje njene skillove ispod.',
  },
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
  emptyBody: {
    hooks:
      'Dodajte repozitorijum ili folder u kome tim čuva hookove. Očekivana struktura (hookovi u korenu, ili u hooks/):',
    skills:
      'Dodajte repozitorijum ili folder u kome tim čuva skillove. Očekivana struktura (skillovi u korenu, u skills/, ili kao u projektu: .claude/skills/, .github/skills/, uputstva u .github/instructions/):',
  },
  emptyTree: {
    hooks: `tim-hooks/
├─ commit-msg
├─ pre-push
└─ lib/                     (pomoćne skripte: samo u hooks/)`,
    skills: `tim-skills/
├─ pregled-koda/
│  └─ SKILL.md
└─ release/
   ├─ SKILL.md
   └─ sablon.md`,
  },
  kind: { git: 'Git repozitorijum', folder: 'Folder' },
  scope: {
    all: 'Hookovi i skillovi (zajednički repozitorijum)',
    hooks: 'Samo hookovi (namenski repozitorijum)',
    skills: 'Samo skillovi (namenski repozitorijum)',
    allShort: 'Hookovi i skillovi',
  },
  scopeAllHint:
    'Zajednički repozitorijum: njegovi hookovi su na kartici Hooks, skillovi na kartici Skills.',
  scopeDesc:
    'Ostatak sadržaja izvora se zanemaruje: niti se nudi repozitorijumima niti se raspoređuje.',
  recursiveLabel: 'Uključi potfoldere',
  recursiveDesc:
    'Skillovi razvrstani po temama (dotnet/revue/SKILL.md): traže se na bilo kojoj dubini u folderima skillova, a ne samo na prvom nivou. Svaki skill zadržava ime svog foldera.',
  form: {
    scope: 'Korišćeni sadržaj',
    recursive: 'Potfolderi',
    from: 'Repozitorijum',
    fromAccounts: 'Iz mojih naloga',
    fromUrl: 'Preko URL-a',
    repository: 'Repozitorijum iz vaših naloga',
    searchRepos: 'Pretraži repozitorijume…',
    loadingRepos: 'Učitavanje repozitorijuma naloga…',
    noRepos: 'Nijedan repozitorijum ne odgovara.',
    private: 'privatni',
    title: 'Novi izvor',
    kind: 'Vrsta',
    url: 'URL repozitorijuma',
    urlPlaceholder: 'https://github.com/tim/skills.git',
    folder: 'Folder',
    folderPlaceholder: 'C:\\Deljeno\\skills, \\\\server\\deo\\skills ili /srv/skills',
    pickFolder: 'Izaberi folder',
    name: 'Naziv (opciono)',
    channel: 'Prati',
    branch: 'Grana (prazno: podrazumevana grana)',
    account: 'Nalog',
    policy: 'Ažuriranja',
    policyDefault: 'Predložena (podrazumevano)',
    submit: 'Dodaj',
    adding: 'Instaliranje…',
    cancel: 'Otkaži',
  },
  channel: {
    stable: 'Tagovi',
    continuous: 'Grana',
    stableShort: 'prati tagove',
    continuousShort: 'prati granu',
  },
  channelDesc: {
    stable: 'Ažurira se pri svakom novom tagu vX.Y.Z (najnovijem).',
    continuous:
      'Ažurira se pri svakom komitu poslatom na granu, bez tagova. Repozitorijum bez tagova vX.Y.Z automatski prati svoju podrazumevanu granu.',
  },
  branchTitle: 'Praćena grana',
  branchDesc: 'Prazno: podrazumevana grana repozitorijuma. Promena grane odmah pokreće proveru.',
  review: {
    title: 'Ova verzija proširuje ono što izvor može da radi',
    hint: 'Nije primenjena automatski: pregledajte ove izmene pre „Ažuriraj”.',
    badge: {
      one: 'Ažuriranje za proveru',
      few: '{count} ažuriranja za proveru',
      other: '{count} ažuriranja za proveru',
    },
    badgeTitle: 'Zadržana: proširuju ono što izvor može da radi. Kliknite da ih pregledate.',
  },
  policy: {
    auto: 'Automatska',
    prompt: 'Predložena',
    autoDesc:
      'Primenjuju se čim se pronađu, pa se prijavljuje šta dodaju. Verzija koja dodaje hook (pokreće se pri svakom commitu) uvek se predlaže, sa detaljima; za skill-ove ispod izaberite šta se primenjuje bez provere.',
    promptDesc: 'Prijavljuju se: pročitate izmene, pa „Ažuriraj”.',
  },
  accept: {
    skills: 'Primeni nove skill-ove',
    skillsDesc: 'Skill je tekst koji asistent čita: dodaje se automatski, pa se prijavljuje.',
    tools: 'Primeni izmenjene dozvoljene alate',
    toolsDesc:
      'Skill koji menja svoje dozvoljene alate (allowed-tools) može da pokreće druge alate bez pitanja.',
    executables: 'Primeni nove izvršne datoteke',
    executablesDesc:
      'Skripte i programi koji dolaze uz skill-ove, a asistent ih može pokrenuti. Isključeno: verzija se zadržava.',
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
  instructions:
    '{count} fajl(ova) sa uputstvima: postavite ih sa stranice „AI asistenti” repozitorijuma',
  targetsTitle: 'Postavi u',
  targetsDesc:
    'Folderi korisnika: ovi skillovi važe u svim repozitorijumima, bez upisivanja u njih. Veza (ili spoj na Windowsu), inače kopija.',
  target: {
    claude: 'Claude',
    copilot: 'GitHub Copilot',
    agents: 'Agenti (zajednički)',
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
    review: '„{name}”: {version} treba proveriti (šira prava)',
    available: '„{name}”: dostupna je {version}',
    applied: '„{name}” ažuriran na {version}',
    upToDate: 'Deljeni izvori su ažurni',
    added: 'Izvor „{name}” je dodat',
    followsBranch: '„{name}” nema tag vX.Y.Z: prati svoju podrazumevanu granu',
  },
  /** Elementi postavljeni u repozitorijum (stranica „AI asistenti”, traka repozitorijuma). */
  repo: {
    group: 'Deljeni izvori',
    addFromSource: 'Iz deljenog izvora…',
    deployTitle: 'Postavi iz deljenog izvora',
    source: 'Izvor',
    noOffers: 'Nema deljenog izvora sa sadržajem. Dodajte ga u Podešavanja › Deljeni izvori.',
    kinds: { skill: 'Skillovi', instruction: 'Uputstva', hooks: 'Hookovi' },
    alreadyDeployed: 'već postavljeno',
    skillTargets: 'Skillovi za',
    instructionTarget: 'Uputstva u',
    targets: {
      claude: 'Claude (.claude/skills)',
      copilot: 'GitHub Copilot (.github/skills)',
      hooks: 'Hookovi repozitorijuma',
      'agents-md': 'AGENTS.md (upravljani blok)',
      'claude-md': 'CLAUDE.md (upravljani blok)',
      'claude-local-md': 'CLAUDE.local.md (upravljani blok, lični)',
      'copilot-instructions': '.github/copilot-instructions.md (upravljani blok)',
      'copilot-file': 'Copilot fajl (.github/instructions)',
    },
    targetHints: {
      claude: 'Folder skillova koji čita Claude Code.',
      copilot: 'Folder skillova koji čita GitHub Copilot.',
      hooks: 'Deljeno: kopirani u .githooks; lokalno: core.hooksPath pokazuje na kopiju izvora.',
      'agents-md': 'Označeni blok se dodaje na kraj fajla; ostatak fajla se nikad ne dira.',
      'claude-md': 'Označeni blok se dodaje na kraj fajla; ostatak fajla se nikad ne dira.',
      'claude-local-md': 'Lični fajl za Claude Code, nikad se ne komituje.',
      'copilot-instructions':
        'Označeni blok se dodaje na kraj fajla; ostatak fajla se nikad ne dira.',
      'copilot-file':
        'Ceo fajl <izvor>-<naziv>.instructions.md, sa obrascem applyTo (podrazumevano **).',
    },
    mode: { local: 'Lokalno', shared: 'Deljeno' },
    modeLong: { local: 'Lokalno, samo za vas', shared: 'Deljeno sa timom (komitovano)' },
    modeHint: {
      local:
        'Samo za vas: link ka kopiji izvora (junction na Windowsu, inače kopija), isključen iz Gita preko .git/info/exclude.',
      shared:
        'Pravi fajlovi, za komit celom timu. Ažuriranja izvora se predlažu, nikad se ne primenjuju bez vaše saglasnosti.',
    },
    modeForced: '{target}: uvek u režimu {mode}.',
    toDeploy: {
      one: '{count} element za postavljanje',
      few: '{count} elementa za postavljanje',
      other: '{count} elemenata za postavljanje',
    },
    deploy: 'Postavi',
    deployed: {
      one: '{count} element postavljen',
      few: '{count} elementa postavljena',
      other: '{count} elemenata postavljeno',
    },
    deployFailed: 'Postavljanje „{item}” nije uspelo',
    facts: { source: 'Izvor', target: 'Odredište', mode: 'Režim', files: 'Fajlovi' },
    status: {
      'up-to-date': 'ažurno',
      'update-available': 'ažuriranje',
      modified: 'izmenjeno',
      missing: 'nedostaje',
      orphan: 'uklonjeno iz izvora',
      'source-missing': 'izvor uklonjen',
    },
    statusHint: {
      missing:
        'Postavljeni fajlovi su nestali iz repozitorijuma. „Preuzmi novu verziju” ih ponovo upisuje; „Ukloni” zaboravlja element.',
      orphan:
        'Ovaj element više ne postoji u izvoru. Fajlovi ostaju kakvi jesu; „Ukloni” ih briše ako nisu menjani.',
      'source-missing':
        'Izvor više nije instaliran (Podešavanja › Deljeni izvori). Fajlovi ostaju kakvi jesu.',
    },
    versionIgnored: 'verzija ignorisana',
    blockBadge: 'upravljani blok: {key} {version}',
    blockTitle:
      'Blok između oznaka <!-- gitsune:begin … --> i <!-- gitsune:end … -->: Gitsune ga zamenjuje pri svakom ažuriranju izvora.',
    fileTitle: 'Postavljeno iz deljenog izvora „{name}”',
    upToDate: 'Ažurno. Nova verzija izvora biće predložena ovde i u traci repozitorijuma.',
    upToDateLocal: 'Ažurno. Lokalne kopije se automatski osvežavaju pri svakom ažuriranju izvora.',
    updateAvailable: 'Dostupna je {version} (instalirana: {installed})',
    sharedHint:
      'Deljeni fajlovi: ništa se ne menja bez vaše saglasnosti. Posle „Primeni”, izmene čekaju komit.',
    localHint: 'Lokalna kopija: biće osvežena pri sledećoj proveri.',
    conflictTitle: 'Izmenjeno u repozitorijumu, a dostupna je {version}',
    conflictHint:
      'Lokalne izmene u: {files}. Izaberite verziju koju zadržavate; ništa se ne prepisuje bez vaše saglasnosti.',
    modifiedTitle: 'Izmenjeno od postavljanja',
    modifiedHint:
      'Lokalne izmene u: {files}. Sledeće ažuriranje izvora pitaće vas koju verziju da zadržite.',
    keepMine: 'Zadrži moje',
    take: 'Preuzmi novu verziju',
    restore: 'Vrati verziju iz izvora',
    takeTitle: 'Zameniti „{item}” verzijom iz izvora?',
    takeMessage: 'Vaše izmene u {files} biće zamenjene (ostaju u Git istoriji ako su komitovane).',
    keptMine: '„{item}”: vaša verzija je zadržana',
    tookIncoming: '„{item}”: primenjena je nova verzija',
    showDiff: 'Prikaži razlike',
    hideDiff: 'Sakrij razlike',
    diffLegend: ' — „−”: repozitorijum, „+”: {version}',
    diffNone: 'Nema razlika u odnosu na izvor.',
    diffFailed: 'Poređenje nije uspelo',
    remove: 'Ukloni',
    removeTitle: 'Ukloniti „{item}” iz repozitorijuma?',
    removeShared:
      'Postavljeni fajlovi se brišu ako nisu menjani (upravljani blok: uklanja se samo blok). Brisanje se vidi u izmenama.',
    removeLocal: 'Lokalna kopija ili link se briše, zajedno sa isključenjem iz Gita.',
    removed: '„{item}” je uklonjen iz repozitorijuma',
    failed: 'Radnja nad izvorima repozitorijuma nije uspela',
    banner: 'Dostupna ažuriranja iz „{name}” {version}: {items}',
    items: { one: '{count} element', few: '{count} elementa', other: '{count} elemenata' },
    bannerConflicts: {
      one: 'od toga {count} izmenjen u repozitorijumu, za razrešavanje',
      few: 'od toga {count} izmenjena u repozitorijumu, za razrešavanje',
      other: 'od toga {count} izmenjenih u repozitorijumu, za razrešavanje',
    },
    see: 'Prikaži',
    apply: 'Primeni',
    applyOptions: 'Drugi načini primene',
    applyOnBranch: 'Primeni na novoj grani ({branch})',
    resolve: 'Razreši…',
    later: 'Kasnije',
    ignore: 'Ignoriši ovu verziju',
    applied: {
      one: '„{name}” {version}: ažuriran {count} element',
      few: '„{name}” {version}: ažurirana {count} elementa',
      other: '„{name}” {version}: ažurirano {count} elemenata',
    },
    appliedHint: 'Izmenjeni fajlovi čekaju komit.',
    conflictsLeft: {
      one: '{count} element izmenjen u repozitorijumu nije ažuriran',
      few: '{count} elementa izmenjena u repozitorijumu nisu ažurirana',
      other: '{count} elemenata izmenjenih u repozitorijumu nije ažurirano',
    },
    conflictsHint: 'Izaberite verziju koju zadržavate u Podešavanja repozitorijuma › AI asistenti.',
    editBlockWarning:
      'Menjate upravljani blok {keys}: sledeće ažuriranje izvora pitaće vas koju verziju da zadržite.',
    editFileWarning:
      'Fajl postavljen iz „{name}”: izmena će izazvati konflikt pri sledećem ažuriranju izvora.',
    usedIn: 'Koristi se u',
    usedInNone: 'Nijedan otvoren ili nedavni repozitorijum ne koristi ovaj izvor.',
    usedInPending: {
      one: '{count} ažuriranje',
      few: '{count} ažuriranja',
      other: '{count} ažuriranja',
    },
    usedInConflicts: {
      one: '{count} konflikt',
      few: '{count} konflikta',
      other: '{count} konflikata',
    },
    openRepoAi: 'Otvori AI asistente za {name}',
  },
  globalSkills: 'Globalni skillovi (svi repozitorijumi): {names}',
  globalSkillsHint: 'Postavljeni iz deljenih izvora (Podešavanja › Deljeni izvori).',
  hooksFromSource: 'Hookovi iz deljenog izvora',
  hooksFromSourceNone: 'Nema izvora sa hookovima',
  hooksFromSourceHint:
    'Globalni folder pokazuje na lokalnu kopiju izvora: ažuriranje izvora ažurira hookove.',
};
