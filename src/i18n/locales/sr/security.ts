import type { Messages } from '../../index';

export const security: Messages['security'] = {
  back: 'Nazad na graf',
  title: 'Bezbednost',
  palette: 'Bezbednost: GitHub upozorenja (code scanning, Dependabot, tajne) i SARIF fajlovi',
  toolbarTitle:
    'Bezbednost: upozorenja GitHub Advanced Security (code scanning, Dependabot, tajne) i SARIF fajlovi',
  refresh: 'Osveži',
  openOnGitHub: 'Otvori na GitHub-u',
  sections: {
    code: 'Code scanning',
    dependabot: 'Dependabot',
    secrets: 'Tajne',
    sarif: 'SARIF fajl',
  },
  scope: {
    branch: 'Ova grana',
    pr: 'Njen PR #{number}',
    noPr: 'Njen PR',
    default: 'Podrazumevana grana',
    branchHint: 'Analize grane „{branch}” (refs/heads/{branch})',
    prHint: 'Analize pull request-a #{number} (spojenog sa ciljnom granom)',
    noPrHint: 'Nema otvorenog pull request-a za ovu granu',
    defaultHint: 'Analize podrazumevane grane repozitorijuma',
  },
  compare: {
    all: 'Sva',
    introduced: 'Uvedena ({count})',
    fixed: 'Ispravljena ({count})',
    allHint: 'Sva otvorena upozorenja ove reference',
    introducedHint: 'Upozorenja otvorena ovde, ali ne na podrazumevanoj grani: donela ih je grana',
    fixedHint:
      'Upozorenja još otvorena na podrazumevanoj grani, ali ispravljena ovde: grana ih uklanja',
  },
  status: {
    introduced: 'Novo',
    fixed: 'Ispravljeno',
    added: 'Dodata',
    removed: 'Uklonjena',
    introducedHint: 'Uvela ga je grana: nema ga na podrazumevanoj grani',
    fixedHint: 'Ispravila ga je grana: još je otvoreno na podrazumevanoj grani',
    addedHint: 'Zavisnost koju je grana dodala (ili ažurirala)',
    removedHint: 'Zavisnost koju je grana uklonila (ili zamenila)',
  },
  review: {
    alerts: 'Upozorenja',
    alertsHint: 'Dependabot upozorenja podrazumevane grane',
    changes: 'Izmene grane',
    changesHint: 'Dependency review: zavisnosti dodate ili uklonjene od {base} do {head}',
    sameBranch: 'Dependency review: trenutna grana je glavna grana, nema šta da se poredi.',
    snapshots:
      'Nepotpuno poređenje: nedostaju podaci grafa zavisnosti (snapshots) za jednu od grana. Pokušajte ponovo posle sledeće analize.',
    unavailable: 'Dependency review nije dostupan za ovu granu.',
    unavailableHint:
      'Grana mora biti objavljena na GitHub-u, a graf zavisnosti uključen u repozitorijumu (Settings › Code security).',
    advisories: 'Poznate ranjivosti',
    noAdvisory: 'Nema poznatih ranjivosti za ovu verziju.',
    removedHint: 'Grana ju je uklonila: zamenska verzija, ako postoji, navedena je posebno.',
  },
  ci: {
    title: 'CI artefakti ({branch})',
    none: 'Nema artefakata za preuzimanje za ovu granu (GitHub ih podrazumevano čuva 90 dana).',
    open: 'Pročitaj SARIF fajlove ovog artefakta',
    artifactHint: 'GitHub Actions artefakt (izvršavanje {run})',
  },
  marks: {
    label: {
      one: '{count} bezbednosni problem u ovoj liniji',
      few: '{count} bezbednosna problema u ovoj liniji',
      other: '{count} bezbednosnih problema u ovoj liniji',
    },
    open: 'Kliknite da ga otvorite u prikazu Bezbednost',
  },
  group: {
    severity: 'Ozbiljnost',
    rule: 'Pravilo',
    file: 'Fajl',
  },
  severity: {
    critical: 'Kritična',
    high: 'Visoka',
    medium: 'Srednja',
    low: 'Niska',
    note: 'Napomena',
  },
  problems: { one: '{count} problem', few: '{count} problema', other: '{count} problema' },
  truncated: 'Delimična lista: čitaju se samo prva upozorenja.',
  empty: {
    code: 'Nema otvorenih code scanning upozorenja za ovu referencu.',
    dependabot: 'Nema otvorenih Dependabot upozorenja.',
    secrets: 'Nije prijavljena nijedna otkrivena tajna.',
    sarif: 'Nema rezultata u ovom fajlu.',
    introduced: 'Grana ne uvodi nijedno upozorenje.',
    fixed: 'Grana ne ispravlja nijedno upozorenje podrazumevane grane.',
    review: 'Grana ne menja nijednu zavisnost.',
  },
  pick: 'Izaberite problem da biste videli detalje.',
  detail: {
    rule: 'Pravilo',
    location: 'Lokacija',
    openAt: '{path}, red {line}',
    notInRepo: 'Fajl van repozitorijuma: {path}',
    openHint: 'Otvori fajl na ovom redu (blame)',
    flow: 'Tok podataka',
    flowCount: { one: '{count} korak', few: '{count} koraka', other: '{count} koraka' },
    help: 'Pomoć za pravilo',
    loadingHelp: 'Učitavanje pomoći…',
    noHelp: 'Nema pomoći za ovo pravilo.',
    manifest: 'Manifest',
    dependabotHint:
      'Dependabot prati zavisnosti podrazumevane grane. Pogođene verzije i ispravljena verzija: pogledajte upozorenje na GitHub-u.',
    secretHint: 'Gitsune nikada ne čita vrednost tajne: pogledajte upozorenje na GitHub-u.',
  },
  errors: {
    forbidden: 'GitHub odbija pristup ovim upozorenjima.',
    hintGhas:
      'GitHub Advanced Security (Code Security, Secret Protection) možda nije uključen za ovaj repozitorijum.',
    hintScope:
      'Token mora imati opseg „security_events” (klasični token) ili dozvolu čitanja ovih upozorenja (token sa finim ovlašćenjima): Podešavanja › Nalozi.',
    hintRole:
      'Neka upozorenja su rezervisana za administratore repozitorijuma (često secret scanning).',
    noAnalysis: 'Nema code scanning analize za ovu referencu.',
    noAnalysisHint:
      'CodeQL u podrazumevanoj konfiguraciji analizira samo podrazumevanu granu, zaštićene grane i pull request-ove ka njima: izaberite „Njen PR” ili „Podrazumevana grana”, ili otvorite SARIF fajl koji pravi vaš CI.',
    accounts: 'Nalozi…',
    retry: 'Pokušaj ponovo',
  },
  sarif: {
    lead: 'Rezultati analize urađene negde drugde (CodeQL ili drugi alat, najčešće u CI-ju): korisno dok GitHub Advanced Security nije uključen za repozitorijum.',
    open: 'Otvori SARIF fajl…',
    change: 'Drugi fajl…',
    pickTitle: 'SARIF fajl',
    recent: 'Nedavno otvoreni',
    forget: 'Ukloni sa liste',
    close: 'Zatvori ovaj izveštaj',
    tools: 'Alati: {tools}',
    failed: 'Čitanje SARIF fajla nije uspelo',
  },
  unsupported:
    'Code scanning, Dependabot i secret scanning dolaze iz GitHub Advanced Security: ovaj repozitorijum nije na GitHub-u. SARIF fajl se ipak može otvoriti.',
};
