import type { Messages } from '../../index';

export const security: Messages['security'] = {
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
    tools: 'Alati: {tools}',
    failed: 'Čitanje SARIF fajla nije uspelo',
  },
  unsupported:
    'Code scanning, Dependabot i secret scanning dolaze iz GitHub Advanced Security: ovaj repozitorijum nije na GitHub-u. SARIF fajl se ipak može otvoriti.',
};
