import type { Messages } from '../../index';

export const hooks: Messages['hooks'] = {
  section: 'Hookovi',
  intro:
    'Hookovi su skripte koje Git pokreće u određenim trenucima (pre commita, pre pusha…). Gitsune pokreće hookove svojih operacija: commit (pre-commit, prepare-commit-msg, commit-msg, post-commit), spajanje (pre-merge-commit, post-merge), rebase (pre-rebase, post-rewrite), checkout i clone (post-checkout), indeks (post-index-change), push (pre-push) i reference (reference-transaction).',
  active: 'Aktivni hookovi',
  activeFrom: 'Folder: {dir}',
  modeNone: 'Nema aktivnih hookova',
  modeLinked: 'Povezani sa „{folder}“ (core.hooksPath)',
  modeCopied: 'Kopirani u .git/hooks',
  notExecutable: 'nije izvršiv',
  notExecutableHint: 'Git zanemaruje ovaj hook: učinite fajl izvršivim (chmod +x).',
  provided: 'Iz repozitorijuma',
  providedNone: 'Nije pronađen folder sa hookovima (.githooks/, .husky/, scripts/git-hooks/…).',
  external: 'Spoljni folder',
  externalHint: 'Hookovi zajednički za više repozitorijuma, smešteni negde drugde na disku.',
  pick: 'Izaberi folder…',
  pickTitle: 'Folder sa hookovima',
  link: 'Poveži',
  linkHint: 'core.hooksPath pokazuje na ovaj folder: hookovi prate izmene repozitorijuma.',
  copy: 'Kopiraj u .git/hooks',
  copyHint: 'Zamrznuta kopija: hookovi se više ne menjaju sa repozitorijumom.',
  current: 'aktivan',
  unset: 'Prekini vezu',
  unsetTitle: 'Prekinuti vezu sa hookovima?',
  unsetMessage:
    'core.hooksPath se uklanja iz konfiguracije repozitorijuma: Git se vraća na hookove iz .git/hooks. Folder se ne menja.',
  remove: 'Obriši hook',
  removeTitle: 'Obrisati hook „{name}“?',
  removeMessage: 'Fajl se briše iz .git/hooks.',
  overwriteTitle: 'Zameniti postojeće hookove?',
  overwriteMessage:
    'Drugačiji hookovi već postoje u .git/hooks ({names}). Biće sačuvani kao kopija (.backup), pa zamenjeni.',
  overwrite: 'Zameni',
  linked: 'Hookovi povezani',
  copied: {
    one: '{count} hook kopiran',
    few: '{count} hooka kopirana',
    other: '{count} hookova kopirano',
  },
  unlinked: 'Veza sa hookovima prekinuta',
  removed: 'Hook obrisan',
  /** Podešavanja › Hookovi: kartice Globalni / Posebni (kao Podešavanja › Skillovi). */
  places: {
    global: 'Globalni',
    globalHint: 'svi repozitorijumi',
    repo: 'Posebni',
    repoHint: 'izabrani repozitorijumi',
  },
  placeIntro: {
    global:
      'Gitsune ih pokreće u svim vašim repozitorijumima, bez upisivanja u njih: folder globalnih hookova, koji može da obezbedi deljeni izvor.',
    repo: 'Postavljeni u izabrane repozitorijume: povezani sa kopijom izvora bez komitovanja (core.hooksPath, prate njegova ažuriranja), ili kopirani u .githooks/ i deljeni sa timom kroz komit. Hook repozitorijuma zamenjuje globalni hook istog imena.',
  },
  repoDeploy: 'Izaberi repozitorijume…',
  repoDeployHint:
    'Prikaz Postavljanja: jedno pravilo po radnom prostoru (svi njegovi repozitorijumi), sa izuzecima po repozitorijumu.',
  repoSingle:
    'Za jedan repozitorijum: podešavanja repozitorijuma › AI asistenti › „Iz deljenog izvora…“.',
  failed: 'Izmena hookova nije uspela',
  security:
    'Hook pokreće kod na vašem računaru: uključujte samo hookove iz pouzdanih repozitorijuma.',
  suggest: 'Ovaj repozitorijum sadrži hookove u {folder}',
  suggestHint: '{hooks} — uključite ih da bi se pokretali pri svakom commitu.',
  suggestLink: 'Uključi',
  suggestLater: 'Kasnije',
  suggestNever: 'Ne pitaj više',
  cloneOption: 'Uključi hookove iz repozitorijuma',
  cloneHint: 'Povezuje folder .githooks/, .husky/… ako postoji. Hookovi pokreću kod.',
  skip: 'Bez hookova',
  skipHint: 'Commit bez pre-commit i commit-msg (kao git commit --no-verify)',
  prePushRefused: 'Hook pre-push je blokirao push',
  prePushRefusedMessage:
    'Hook je odbio slanje. Ispravite prijavljeni problem ili ipak uradite push bez pokretanja hooka (--no-verify).',
  pushWithoutHooks: 'Push bez hookova',
  enable: 'Uključi {name} u Gitsune-u',
  disable: 'Isključi {name} u Gitsune-u',
  disabledBadge: 'isključen',
  toggleHint:
    'Isključen hook se preskače samo u Gitsune-u (lokalno podešavanje na ovom računaru); fajl ostaje i git iz komandne linije ga i dalje pokreće.',
  refused: 'Hook {name} je blokirao operaciju',
  refusedMessage:
    'Ispravite prijavljeni problem ili nastavite bez hookova koji mogu da odbiju (kao --no-verify).',
  continueWithoutHooks: 'Nastavi bez hookova',
  unusedBadge: 'Gitsune ga ne pokreće',
  unusedHint:
    'Ovaj hook pripada operaciji koju Gitsune ne radi (git am, gc, serverska strana…): može ga pokrenuti samo git iz komandne linije.',
  useGlobal: 'Koristi globalne hookove',
  globalBadge: 'globalni',
  globalHint: 'Globalni hook Gitsune-a (Podešavanja → Hookovi), primenjen na ovaj repozitorijum.',
  overridesBadge: 'zamenjuje globalni',
  overridesHint: 'Ovaj hook repozitorijuma se pokreće umesto globalnog hooka istog imena.',
  globalTitle: 'Globalni hookovi',
  globalIntro:
    'Hookovi koji se primenjuju na sve repozitorijume u Gitsune-u. Hook istog imena u repozitorijumu ga zamenjuje; svaki repozitorijum može i da isključi hook ili da ignoriše globalne hookove (podešavanja repozitorijuma).',
  globalNone: 'Nema foldera globalnih hookova',
  globalPick: 'Izaberi folder…',
  globalCreate: 'Napravi podrazumevani folder',
  globalOpen: 'Otvori folder',
  globalClear: 'Prestani da koristiš globalne hookove',
  globalList: 'Hookovi u folderu',
  globalEmpty:
    'U ovom folderu nema hookova: napravite jedan („Novi hook”) ili dodajte skripte nazvane pre-commit, commit-msg…',
  globalCliNote:
    'Ovi hookovi važe samo za operacije u Gitsune-u: git iz komandne linije ne zna za njih.',
  templates: {
    open: 'Šabloni',
    title: 'Šabloni hookova',
    descNew: 'Izaberite šablon: on određuje hook i njegovu skriptu, koje zatim prilagodite.',
    descExisting: 'Šabloni za {hook}, dodaju se na kraj skripte (svaki u svom bloku).',
    none: 'Nema šablona za {hook}.',
    close: 'Zatvori šablone',
    use: 'Koristi',
    add: 'Dodaj',
    added: 'Šablon „{name}” je dodat: pregledajte ga, pa sačuvajte.',
    exists: 'Hook {hook} već postoji: otvorite ga da biste dodali ovaj šablon.',
    config: 'Podesivo:',
    categories: {
      dotnet: '.NET',
      messages: 'Poruke commit-a',
      quality: 'Kvalitet i bezbednost',
      push: 'Push i tim',
    },
    items: {
      sortUsings: {
        name: 'Sortiraj C# using',
        desc: 'Sortira using direktive indeksiranih .cs fajlova (global, System, ostali, static, alias) i uklanja duplikate: manje konflikata, i lakše se razrešavaju.',
      },
      sortCsproj: {
        name: 'Sortiraj elemente .NET projekata',
        desc: 'Sortira PackageReference, ProjectReference, Compile… u ItemGroup-ovima (.csproj, .props, .targets) po tipu pa po imenu, bez duplikata; grupa sa elementima u više redova ostaje netaknuta.',
      },
      dotnetFormat: {
        name: 'Proveri formatiranje (dotnet format)',
        desc: 'Odbija commit ako indeksirani C# fajlovi ne poštuju .editorconfig. Bez .NET SDK-a ne radi ništa.',
      },
      ticketReference: {
        name: 'Referenca tiketa na početku poruke',
        desc: 'Poruka mora da počne referencom tiketa: podrazumevano ABC-123 (Jira), AB#123 (Azure Boards) ili #123. Merge, revert i fixup! su prihvaćeni.',
      },
      ticketFromBranch: {
        name: 'Tiket iz imena grane',
        desc: 'Dodaje na početak poruke referencu pronađenu u imenu grane (feature/ABC-123-… → „ABC-123”), ako je već nema.',
      },
      conventionalCommits: {
        name: 'Conventional Commits',
        desc: 'Rezime prati „tip(opseg): opis” (feat, fix, docs, refactor…).',
      },
      diffCheck: {
        name: 'Razmaci i oznake konflikta',
        desc: 'Odbija razmake na kraju reda i zaostale oznake konflikta (git diff --check).',
      },
      largeFiles: {
        name: 'Preveliki fajlovi',
        desc: 'Odbija indeksirane fajlove veće od 5 MB, bolje ih je pratiti preko Git LFS-a.',
      },
      secrets: {
        name: 'Tajne u kodu',
        desc: 'Odbija očigledne privatne ključeve i tokene (AWS, GitHub, Slack, Anthropic, OpenAI, Google) u dodatim redovima.',
      },
      protectBranches: {
        name: 'Bez direktnog push-a na main',
        desc: 'Odbija push na main ili master: koristite pull request.',
      },
      runTests: {
        name: 'Testovi pre push-a',
        desc: 'Pokreće testove (npm test, dotnet test, cargo test ili podešenu komandu) i otkazuje push ako ne prođu.',
      },
      dependenciesChanged: {
        name: 'Zavisnosti izmenjene pull-om',
        desc: 'Posle merge-a ili pull-a ukazuje na izmenjene fajlove zavisnosti (npm, NuGet, Cargo…) koje treba obnoviti.',
      },
    },
  },
  editor: {
    add: 'Novi hook',
    edit: 'Izmeni {name}',
    view: 'Prikaži {name}',
    delete: 'Obriši {name}',
    deleteTitle: 'Obrisati globalni hook „{name}”?',
    deleteMessage:
      'Fajl se briše iz foldera globalnih hookova: više se ne pokreće ni u jednom repozitorijumu.',
    deleted: 'Globalni hook obrisan',
    name: 'Hook',
    runByGitsune: 'Pokreće ih Gitsune',
    others: 'Ostali (git iz komandne linije)',
    exists: 'već postoji',
    save: 'Sačuvaj',
    saved: 'Globalni hook sačuvan',
    back: 'Nazad na listu',
    loading: 'Čitanje hooka…',
    readOnlyBadge: 'samo za čitanje',
    readOnly:
      'Ovi hookovi dolaze iz deljenog izvora: ovde su samo za čitanje, izmenite ih u izvoru.',
    discardTitle: 'Odbaciti izmene?',
    discardMessage: 'Izmene fajla „{name}” nisu sačuvane.',
    discard: 'Odbaci',
    keys: '{complete}: predlozi · {save}: sačuvaj · Tab: uvlačenje',
    executable: 'Sačuvan kao izvršni (chmod +x).',
    label: 'Sadržaj hooka {name}',
    snippets: {
      if: 'uslov',
      ifElse: 'uslov sa inače',
      for: 'petlja kroz listu',
      while: 'petlja dok važi',
      case: 'izbor po šablonu',
      function: 'funkcija',
      stagedFiles: 'indeksirani fajlovi (dodati, kopirani, izmenjeni)',
      readInput: 'čitanje standardnog ulaza red po red',
      fail: 'odbijanje operacije sa porukom',
    },
    variables: {
      gitDir: '.git folder repozitorijuma',
      indexFile: 'indeks fajl repozitorijuma',
      status: 'izlazni kod poslednje komande',
      count: 'broj argumenata',
      all: 'svi argumenti',
      script: 'putanja hooka',
    },
  },
  params: {
    'pre-commit': 'Bez argumenata.\nIzlazni kod različit od nule otkazuje commit.',
    'prepare-commit-msg':
      '$1: fajl poruke, za izmenu\n$2: poreklo poruke (message, template, merge, squash ili commit)\n$3: izvorni commit (uz --amend)',
    'commit-msg': '$1: fajl sa porukom commita\nIzlazni kod različit od nule otkazuje commit.',
    'post-commit': 'Bez argumenata. Pokreće se posle commita: ne može da ga otkaže.',
    'pre-merge-commit': 'Bez argumenata.\nIzlazni kod različit od nule otkazuje merge.',
    'post-merge': '$1: 1 ako je merge bio squash, inače 0',
    'pre-rebase':
      '$1: uzvodna grana\n$2: grana koja se rebase-uje (prazno: trenutna grana)\nIzlazni kod različit od nule otkazuje rebase.',
    'post-rewrite':
      '$1: komanda koja je pokrenula (amend ili rebase)\nStandardni ulaz: „<stari sha> <novi sha>” po prepisanom commitu',
    'post-checkout': '$1: prethodni HEAD\n$2: novi HEAD\n$3: 1 za promenu grane, 0 za fajlove',
    'post-index-change':
      '$1: 1 ako se radna kopija promenila\n$2: 1 ako su se promenili samo indikatori indeksa',
    'pre-push':
      '$1: ime remote-a\n$2: adresa remote-a\nStandardni ulaz: „<lokalna ref> <lokalni sha> <udaljena ref> <udaljeni sha>” po referenci\nIzlazni kod različit od nule otkazuje push.',
    'reference-transaction':
      '$1: stanje (prepared, committed ili aborted)\nStandardni ulaz: „<stari sha> <novi sha> <ref>” po referenci\nKod različit od nule u stanju prepared otkazuje operaciju.',
    other: 'Hook koji Gitsune ne pokreće: argumente pogledajte u „git help githooks”.',
  },
};
