import type { Messages } from '../../index';

export const errors: Messages['errors'] = {
  unknown: 'Neočekivana greška.',
  withDetail: '{message} ({detail})',
  notARepo: '„{subject}” nije Git repozitorijum.',
  bareRepo: 'Repozitorijumi bez radne kopije nisu podržani ({subject}).',
  alreadyRepo: '„{subject}” je već Git repozitorijum.',
  pathNotFound: 'Putanja nije pronađena: {subject}.',
  refNotFound: 'Referenca nije pronađena: {subject}.',
  branchNotFound: 'Grana „{subject}” nije pronađena.',
  branchExists: 'Grana „{subject}” već postoji.',
  invalidRefName: 'Neispravan naziv: „{subject}”.',
  currentBranch: 'Nije moguće obrisati „{subject}”: to je trenutna grana.',
  notMerged: 'Grana „{subject}” nije merge-ovana u trenutnu granu.',
  detachedHead: 'HEAD je odvojen: prvo izdvojite (checkout) granu.',
  unbornHead: 'Repozitorijum još nema nijedan komit.',
  nothingToCommit: 'Nema ničega za commit: prvo uradite stage izmena.',
  emptyMessage: 'Poruka komita je prazna.',
  noIdentity: 'Nedostaje Git identitet: unesite ime i adresu (user.name, user.email).',
  hunkNotFound: 'Blok nije pronađen: fajl se promenio, osvežite prikaz.',
  branchCheckedOut: 'Grana je već izvučena u drugoj radnoj kopiji ({subject}).',
  worktreeLocked: 'Worktree „{subject}” je zaključan: prvo ga otključajte.',
  worktreeHasChanges: 'Worktree „{subject}” ima izmene koje nisu commit-ovane.',
  noLinesSelected: 'Nijedna izmenjena linija nije izabrana.',
  linesUnsupported:
    '„{subject}” se ne može stage-ovati liniju po liniju (binarni, obrisani ili prevelik fajl): stage-ujte ga ceo.',
  fileNotInCommit: '„{subject}” nije izmenjen ovim komitom.',
  missingCommits: 'Komitovi pull request-a nedostaju u vašoj kopiji: uradite fetch.',
  nothingToStash: 'Nema izmena za stash.',
  stashEmpty:
    'Stash nije sadržao nijednu od trenutnih izmena: uklonjen je, a u radnoj kopiji ništa nije dirano.',
  conflicts: 'Još ima konflikata za razrešavanje.',
  localChangesWouldBeOverwritten:
    'Vaše lokalne izmene bi bile prepisane: {subject}. Uradite commit ili stash.',
  dirtyWorktree: 'Lokalne izmene bi bile prepisane: prvo uradite commit ili stash.',
  operationInProgress: 'Operacija je već u toku: završite je ili je prekinite.',
  noOperation: 'Nijedna operacija nije u toku.',
  unsupportedOperation:
    'Ovu operaciju ({subject}) je pokrenuo drugi alat: završite je iz komandne linije.',
  mergeCommit: '{subject} nije moguć na merge komitu.',
  notInHistory: 'Commit {subject} nije u istoriji trenutne grane (prateći prve roditelje).',
  tooManyCommits:
    'Više od {subject} commitova za prepisivanje: izaberite noviji commit ili uradite običan rebase.',
  headMoved: 'Grana se u međuvremenu promenila: ponovo otvorite interaktivni rebase.',
  notConflicted: '„{subject}” nije u konfliktu.',
  invalidSide: 'Nepoznata strana: {subject}.',
  noUpstream: 'Grana „{subject}” ne prati nijednu udaljenu granu: prvo uradite push.',
  upstreamGone: 'Praćena grana „{subject}” više ne postoji na serveru.',
  notFastForward:
    '„{subject}” se razišla sa lokalnom granom: pull samo unapred (pull.ff=only) ne spaja i ne rebase-uje. Izaberite Pull (spajanje) ili Pull (rebase).',
  noRemote: 'Nema remote-a: dodajte ga.',
  ambiguousRemote: 'Ima više remote-ova: izaberite koji da se koristi.',
  dubiousOwnership:
    'Ovaj folder pripada drugom korisniku: Git iz bezbednosnih razloga odbija da ga otvori ({subject}).',
  remoteNotFound: 'Remote nije pronađen: {subject}.',
  remoteExists: 'Remote {subject} već postoji.',
  rejected: 'Server je odbio push.',
  rejectedNonFastForward:
    'Odbijeno: udaljena grana sadrži komite kojih nema lokalno (prvo uradite pull).',
  staleLease: 'Udaljena grana se promenila od poslednjeg fetch-a: uradite fetch pre forsiranja.',
  authFailed: '{subject} je odbio prijavu: dodajte nalog sa tokenom.',
  sshKey:
    '{subject} nije prihvatio nijedan SSH ključ: dodajte ključ SSH agentu ili ga povežite sa nalogom.',
  sshHostKey:
    'SSH ključ hosta {subject} je nepoznat ili promenjen: povežite se jednom iz terminala (`ssh -T git@{subject}`) da ga sačuvate u ~/.ssh/known_hosts, pošto proverite njegov otisak.',
  certificate: 'Sertifikat je odbijen ({subject}).',
  network: 'Mrežna greška ({subject}).',
  transportInterrupted:
    'Veza sa {subject} je prekinuta tokom prenosa (neočekivan kraj toka). To je često privremeno (mreža, VPN, proksi): pokušajte ponovo.',
  destinationExists: 'Folder „{subject}” već postoji i nije prazan.',
  flowNotEnabled: 'Git Flow nije uključen u ovom repozitorijumu.',
  flowSameBranches: 'Produkciona i razvojna grana moraju biti različite.',
  flowSupportFinish: 'Grana za podršku (support) se ne završava.',
  nameRequired: 'Unesite naziv.',
  invalidPattern: 'Neispravan šablon: „{subject}”.',
  gitUnavailable: 'Git nije pronađen: potreban je za Git LFS (ugrađen ili instaliran).',
  lfsUnavailable: 'Git LFS nije pronađen.',
  hookFailed: 'Hook {subject} je odbio operaciju.',
  hookExists: 'Već postoje drugačiji hookovi: {subject}.',
  noHooks: 'Nema hookova u „{subject}”.',
  commandFailed: 'Komanda „{subject}” nije uspela.',
  terminalNotFound:
    'Terminal nije pronađen: unesite njegovu komandu u podešavanjima (Git › Terminal).',
  invalidKeyName: 'Neispravan naziv ključa: „{subject}”.',
  keyExists: 'Ključ „{subject}” već postoji.',
  sshKeyFailed: 'Nije moguće napraviti SSH ključ.',
  signingFailed:
    'Nije moguće potpisati commit pomoću {subject}. Proverite ključ za potpisivanje (podešavanja repozitorijuma › Potpisivanje).',
  keyringUnavailable: 'Sistemski privezak ključeva (keychain) nije dostupan.',
  accountNotFound: 'Nalog nije pronađen: {subject}.',
  missingToken: 'Nalog „{subject}” nema token: dodajte ga.',
  accountLabelRequired: 'Dajte nalogu naziv.',
  accountHostRequired: 'Unesite adresu (host) Git servera.',
  emptyComment: 'Komentar je prazan.',
  ownPullRequest:
    'Ne možete odobriti niti tražiti izmene na sopstvenom pull requestu: komentarišite ga.',
  azureOrganizationRequired: 'Unesite Azure DevOps organizaciju.',
  azureOrganizationNotFound:
    'Azure DevOps organizacija „{subject}” ne postoji: proverite njeno ime (ono iz adrese dev.azure.com/…).',
  authModeUnsupported:
    'Ovaj način prijave ovde nije moguć: Microsoft Entra ID za dev.azure.com, Windows nalog za Azure DevOps Server.',
  windowsAuthUnsupported:
    'Integrisani Windows nalog je dostupan samo na Windowsu: na ovom sistemu koristite lični token (PAT).',
  windowsAuthRejected:
    '{subject} odbija vaš Windows nalog: proverite prava na serveru ili koristite lični token (PAT).',
  insecureUrl:
    'Nešifrovana adresa je odbijena ({subject}): serveru se mora pristupiti preko HTTPS-a.',
  signInExpired:
    'Microsoft prijava je istekla za „{subject}”: ponovo prijavite nalog (Nalozi › Prijava preko Microsofta).',
  signInDenied: 'Microsoft prijava je odbijena (od vas ili od administratora tenanta).',
  signInFailed: 'Microsoft prijava nije uspela.',
  updateFailed: 'Ažuriranje nije uspelo.',
  updateCancelled:
    'Instalacija je otkazana (administratorska lozinka odbijena ili prozor zatvoren).',
  updateSignature: 'Potpis ažuriranja nedostaje ili nije ispravan: nije instalirano.',
  executableFile:
    '„{subject}” je program: Gitsune ga ne otvara, može samo da ga prikaže u fascikli.',
  mergeToolNotSet: 'Nije izabran alat za spajanje: Podešavanja › Git.',
  programNotApproved:
    'Program nije dozvoljen ({subject}): prihvatite ga u sistemskoj potvrdi ili ga promenite u Podešavanjima.',
  superseded: 'Zahtev je zamenjen novijim.',
  tokenRejected: '{subject} je odbio token: neispravan je ili je istekao.',
  forbidden: '{subject} je odbio pristup: token nema dovoljno dozvola.',
  providerNotFound: 'Nije pronađeno na {subject}: proverite host, organizaciju ili dozvole tokena.',
  invalidUrl: 'Neispravna adresa: „{subject}”.',
  ssoRequired:
    'Organizacija zaštićena SAML-om ({subject}): odobrite token za ovu organizaciju (GitHub › Settings › Tokens › Configure SSO), pa pokušajte ponovo.',
  rateLimited: 'Dostignuto ograničenje zahteva na {subject}: pokušajte ponovo za nekoliko minuta.',
  blocked:
    'Lokalna ili privatna adresa je odbijena ({subject}): za server u lokalnoj mreži uključite „Server u lokalnoj mreži” u njegovim podešavanjima.',
  issueNotFound: '{subject} nije pronađen ili nije vidljiv ovom nalogu.',
  pullRequestNotFound: 'Pull request {subject} nije pronađen ili nije vidljiv ovom nalogu.',
  deviceCodeExpired: 'Kod za prijavu je istekao: počnite ponovo.',
  authorizationDenied: 'Prijava je odbijena na GitHub stranici.',
  deviceFlowDisabled: 'Prijava kodom nije dostupna: koristite lični pristupni token.',
  providerApi: 'Greška servisa {subject}.',
  timeout: '{subject} ne odgovara (isteklo vreme).',
  unsupportedProvider: 'Nije podržano za {subject}.',
  missingScope: 'Tokenu nedostaje potrebna dozvola „{subject}”.',
  issuesDisabled:
    'Praćenje problema je isključeno za {subject}: uključite ga u podešavanjima repozitorijuma kod hosta.',
  unsafePath: 'Putanja nije dozvoljena: {subject} (mora ostati u radnoj kopiji, van .git).',
  fileTooLarge: 'Fajl je prevelik za uređivanje ovde: {subject}.',
  invalidSarif: 'Nečitljiv SARIF fajl: {subject}',
  downloadTooLarge: 'Preuzimanje je preveliko: {subject}',
  notText: '{subject} nije tekstualni fajl.',
  noRelease:
    'Nema objavljene verzije u „{subject}”: potreban je tag vX.Y.Z (ili izaberite kontinuirani kanal).',
  sourceUnavailable:
    'Folder izvora nije dostupan: {subject}. I dalje se koristi poslednja lokalna kopija.',
  foreignPath: '„{subject}” već postoji i nije ga napravio Gitsune: ne dira se.',
  locallyModified:
    '„{subject}” je izmenjen od postavljanja: prvo izaberite verziju koju zadržavate.',
  managedBlock:
    'Neispravne oznake upravljanog bloka u „{subject}” (<!-- gitsune:begin … --> bez kraja…): ispravite ih ručno.',
  hooksPathInUse:
    'core.hooksPath već pokazuje na „{subject}”: uklonite to podešavanje (Podešavanja repozitorijuma › Hookovi) ili postavite hookove u deljenom režimu.',
  invalidSkillName:
    'Ime skill-a nije prihvaćeno: „{subject}” (mala slova, cifre i crtice, najviše 64 znaka).',
  sourceSkill: 'Ovaj skill dolazi iz deljenog izvora „{subject}”: izmenite ga u izvoru.',
  sourceHooks: 'Ovi hookovi dolaze iz deljenog izvora „{subject}”: izmenite ih u izvoru.',
  aiKeyMissing: 'Nema API ključa za {subject}: dodajte ga u Podešavanja › AI.',
  aiKeyRejected: '{subject} je odbio API ključ: proverite ga u Podešavanja › AI.',
  aiBusy:
    '{subject} je preopterećen ili je dostignuto ograničenje zahteva: pokušajte ponovo za trenutak.',
  aiRefused: 'Model je odbio da odgovori ({subject}).',
  aiServerUnreachable:
    'Lokalni server modela ne odgovara na „{subject}”: pokrenite ga (LM Studio: Developer › Start Server; Ollama: otvorite aplikaciju) ili ispravite adresu u Podešavanja › AI.',
  aiModelMissing:
    'Model „{subject}” nije pronađen: izaberite drugi u Podešavanja › AI (lokalni server: preuzmite ga ili učitajte).',
  aiContextExceeded:
    'Zahtev premašuje kontekst modela {subject}: pošaljite manje izmena ili ga povećajte u lokalnom serveru (LM Studio: Context Length; Ollama: num_ctx).',
  aiProvider: 'Greška AI servisa {subject}.',
  aiDisabled:
    'AI funkcije su isključene na ovom računaru pravilom {subject} (postavio ga je vaš administrator; `local` dozvoljava samo lokalni model, bez agenata za kod).',
  agentTasksDenied:
    'GitHub odbija pristup zadacima Copilot agenta ({subject}): potreban je token sa preciznim dozvolama (ili GitHub App) sa dozvolom „Agent tasks”, Copilot pretplata koja uključuje cloud agenta i agent uključen za ovaj repozitorijum.',
  claudeMissing:
    'Claude Code nije pronađen: instalirajte CLI `claude` (claude.ai/code), prijavite se sa `claude auth login`, pa pokušajte ponovo.',
  copilotMissing:
    'GitHub Copilot CLI nije pronađen: instalirajte ga (vidi Podešavanja › AI), pa ponovo pokrenite Gitsune.',
  copilotLogin:
    'GitHub Copilot CLI nije prijavljen: koristite „Prijavi se“ u Podešavanja › AI ili pokrenite `copilot login` u terminalu.',
  locked: 'Repozitorijum je zaključao drugi program (.lock fajl).',
  alreadyExists: 'Već postoji.',
  notFound: 'Nije pronađeno.',
  io: 'Greška ulaza/izlaza.',
  task: 'Zadatak je prekinut.',
  git: 'Git greška.',
};
