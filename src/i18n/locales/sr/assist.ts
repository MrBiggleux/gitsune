import type { Messages } from '../../index';

/** AI pomoć: podešavanja (dobavljač, model, ključ) i pisanje poruka commit-a. */
export const assist: Messages['assist'] = {
  intro:
    'Gitsune može da piše poruke commit-a, objasni commit, pregleda izmene pre commit-a, predloži razrešenje konflikata i napiše hookove i skillove, uz model po vašem izboru. Ništa se ne šalje dok to ne zatražite, i samo ono što je potrebno za zahtev (indeksirani diff, commit, konflikti ili skripta).',
  provider: 'Dobavljač',
  enabled: 'AI funkcije',
  enabledDesc:
    'AI pomoć, editori skillova i fajlova asistenata. Kad su isključene, ništa u vezi sa AI-jem se ne prikazuje u Gitsune-u i ništa se ne šalje (podrazumevano).',
  providerDesc: 'Dobavljač dobija samo ono što zatražite da obradi.',
  providers: {
    anthropic: 'Claude (Anthropic)',
    openai: 'ChatGPT (OpenAI)',
    gemini: 'Gemini (Google)',
    copilot: 'GitHub Copilot',
    local: 'Lokalni model',
    compatible: 'Pristupna tačka kompatibilna sa OpenAI',
  },
  model: 'Model',
  modelDesc:
    'Cena po milion tokena (ulaz / izlaz), naplaćuje dobavljač na vaš nalog. Poruka commit-a koristi nekoliko hiljada.',
  modelHints: {
    fast: 'Najbrži i najjeftiniji',
    balanced: 'Brz i precizniji',
    capable: 'Najsposobniji',
  },
  key: 'API ključ',
  keyDesc: 'Čuva se u privesku ključeva sistema, nikad u fajlu.',
  keyNotes: {
    openai: 'Ključ OpenAI API-ja, naplaćuje se po upotrebi: ChatGPT pretplata ga ne uključuje.',
    gemini:
      'Ključ Gemini API-ja, napravljen u Google AI Studio. Početne cene: Google ih podiže krajem 2026. (Flash i Argon).',
  },
  keySaved: 'Ključ sačuvan u privesku ključeva',
  createKey: 'Napravi ključ',
  save: 'Sačuvaj',
  verify: 'Proveri',
  remove: 'Ukloni ključ',
  verified: 'Ključ je ispravan',
  saved: 'Ključ sačuvan',
  removed: 'Ključ uklonjen',
  checkFailed: 'Ključ nije proveren',
  saveFailed: 'Čuvanje ključa nije uspelo',
  commit: {
    generate: 'Napiši poruku uz AI',
    stop: 'Pisanje u toku: kliknite da zaustavite',
    setup: 'AI pomoć treba podesiti (Podešavanja › AI)',
    nothingStaged: 'Prvo indeksirajte izmene',
    failed: 'Pisanje poruke nije uspelo',
    replaceTitle: 'Zameniti poruku?',
    replaceMessage: 'Već uneta poruka biće zamenjena onom koju predlaže AI.',
    replace: 'Zameni',
    truncated: {
      one: 'Diff je predugačak: {count} fajl je poslat samo kao sažetak ({files})',
      few: 'Diff je predugačak: {count} fajla su poslata samo kao sažetak ({files})',
      other: 'Diff je predugačak: {count} fajlova je poslato samo kao sažetak ({files})',
    },
  },
  local: {
    server: 'Server',
    serverDesc:
      'Program koji pokreće model na vašem računaru. Pokrenite njegov lokalni server (LM Studio: kartica Developer › Start Server; Ollama: pokreće se sa aplikacijom).',
    custom: 'Drugo (unesite adresu)',
    url: 'Adresa API-ja',
    checking: 'Povezivanje sa serverom…',
    reachable: {
      one: 'Server je dostupan: {count} model',
      few: 'Server je dostupan: {count} modela',
      other: 'Server je dostupan: {count} modela',
    },
    connected: {
      one: 'Lokalni server je dostupan: {count} model',
      few: 'Lokalni server je dostupan: {count} modela',
      other: 'Lokalni server je dostupan: {count} modela',
    },
    test: 'Testiraj',
    download: 'Preuzmi {name}',
    modelDesc: 'Model preuzet na server, izaberite ga sa liste ili ga unesite.',
    modelPlaceholder: 'Izaberite model',
    noModels:
      'Na ovom serveru nema modela: preuzmite jedan (na primer Qwen3 ili Gemma 3), pa kliknite na „Testiraj“.',
    unknownModel:
      'Server ne nudi ovaj model: izaberite jedan sa liste (ili ga učitajte u serveru).',
    note: 'Ništa ne napušta vaš računar i ključ nije potreban. Lokalni model je sporiji i manje precizan od modela na mreži: Gitsune mu šalje kraći diff, a preporučuje se kontekst od najmanje 8.000 tokena (podešavanje servera).',
  },
  compatible: {
    urlDesc:
      '„Chat Completions” pristupna tačka kompatibilna sa OpenAI (Azure OpenAI, Mistral, OpenRouter, poslovni prolaz…), sa vašim ličnim ključem.',
    examples: 'Primeri: {list}',
    connected: {
      one: 'Pristupna tačka je dostupna: {count} model',
      few: 'Pristupna tačka je dostupna: {count} modela',
      other: 'Pristupna tačka je dostupna: {count} modela',
    },
    testFailed: 'Testiranje pristupne tačke nije uspelo',
    modelDesc:
      'Naziv modela kod ovog dobavljača; „Testiraj” navodi one koje nudi (i proverava ključ).',
    note: 'Zahtev odlazi na ovu adresu sa vašim ključem, sačuvanim u sistemskom privesku ključeva. Cene i čuvanje podataka su kao kod ovog dobavljača.',
  },
  mcp: {
    title: 'MCP server',
    enabled: 'Gitsune MCP server',
    enabledDesc:
      'Omogućava Claude Code-u, GitHub Copilot-u, VS Code-u… da pregledaju repozitorijume poznate Gitsune-u (imena i oznake koje ste im dali, stanje, grane, poslednje commitove), samo za čitanje. Kad je isključen, server odbija da se pokrene.',
    add: 'Dodaj asistentu',
    copy: 'Kopiraj',
    copied: 'Konfiguracija je kopirana',
    tools: 'Alati (samo čitanje):',
    targets: {
      claude: {
        name: 'Claude Code',
        desc: 'Pokrenite ovu komandu jednom u terminalu: server je tada dostupan u svim vašim projektima.',
      },
      copilot: {
        name: 'GitHub Copilot CLI',
        desc: 'Stavite ovo u ~/.copilot/mcp-config.json (ili dodajte sa /mcp add u Copilot CLI-ju).',
      },
      vscode: {
        name: 'VS Code (Copilot)',
        desc: 'Stavite ovo u mcp.json VS Code-a (komanda „MCP: Open User Configuration”) ili u .vscode/mcp.json.',
      },
      other: {
        name: 'Ostali (Claude Desktop, Cursor…)',
        desc: 'Format „mcpServers” zajednički za većinu MCP klijenata.',
      },
    },
  },
  copilot: {
    cli: 'GitHub Copilot CLI',
    detecting: 'Traženje CLI-ja…',
    installed: 'Instalirana verzija {version}: Gitsune je pokreće za svaki zahtev.',
    missing: 'Nije pronađen: instalirajte ga, pa kliknite „Traži ponovo“.',
    install: 'Instaliraj',
    detect: 'Traži ponovo',
    login: 'Prijava',
    loginDesc:
      'Sa vašim GitHub nalogom i njegovom Copilot pretplatom (ličnom ili poslovnom): Gitsune ne vidi nijedan token. Sesija GitHub CLI-ja (gh) takođe radi.',
    loginButton: 'Prijavi se',
    switchAccount: 'Promeni nalog',
    connected: 'Prijavljena',
    disconnected: 'Nije prijavljena',
    notConnected: 'Prijava nije pronađena.',
    viaLogin:
      'Prijavljena na GitHub kao @{login} (copilot login); ako je token istekao, Gitsune će vam reći pri prvom zahtevu.',
    viaConfig: 'Prijavljena na GitHub (token u konfiguraciji Copilot CLI-ja).',
    viaGh: 'Prijavljena preko sesije GitHub CLI-ja (gh) kao @{login}.',
    viaEnv:
      'Identifikovana promenljivom okruženja {variable}, koja ima prednost nad prijavljenim nalogom.',
    loggingIn: 'Čeka se odobrenje…',
    deviceTitle: 'Unesite ovaj kod na GitHub-u',
    deviceHint:
      'Kod je kopiran i GitHub stranica otvorena: nalepite ga, pa odobrite GitHub Copilot CLI. Gitsune se ažurira kada pristup bude odobren.',
    copyCode: 'Kopiraj kod',
    codeCopied: 'Kod je kopiran',
    openDevice: 'Otvori GitHub',
    loggedIn: 'GitHub Copilot CLI je prijavljen',
    loginFailed: 'Prijava nije uspela: pokrenite „copilot login --device-code“ u terminalu',
    modelDesc:
      '„auto“ pušta Copilot da izabere; inače model iz vaše pretplate (komanda /model u CLI-ju ih navodi).',
    note: 'Svaki zahtev se računa u potrošnju vaše Copilot pretplate. Model nema nijedan alat: ništa ne čita i ne menja na vašem računaru.',
  },
  explain: {
    action: 'Objasni uz AI',
    title: 'Objašnjenje AI-ja',
    stop: 'Zaustavi',
    again: 'Objasni ponovo',
    close: 'Zatvori objašnjenje',
    writing: 'Čitanje commit-a…',
    failed: 'Objašnjenje commit-a nije uspelo',
    truncated: {
      one: '{count} fajl je pročitan samo kao sažetak (commit je predugačak).',
      few: '{count} fajla su pročitana samo kao sažetak (commit je predugačak).',
      other: '{count} fajlova je pročitano samo kao sažetak (commit je predugačak).',
    },
  },
  branch: {
    action: 'Objasni uz AI',
    title: 'Grana {branch}',
    subtitle: 'U poređenju sa {base}',
    noBase: 'Poslednji commit-ovi grane',
    writing: 'Čitanje grane…',
    note: 'Commit-ovi grane i njen diff od zajedničkog pretka šalju se izabranom modelu.',
    failed: 'Objašnjenje grane nije uspelo',
    truncated: {
      one: '{count} fajl je pročitan samo kao sažetak (diff je predugačak).',
      few: '{count} fajla su pročitana samo kao sažetak (diff je predugačak).',
      other: '{count} fajlova je pročitano samo kao sažetak (diff je predugačak).',
    },
  },
  review: {
    action: 'Pregledaj uz AI',
    title: 'Pregled AI-ja',
    subtitle: 'Indeksiranih fajlova: {count}',
    stop: 'Zaustavi',
    again: 'Pregledaj ponovo',
    writing: 'Pregled indeksiranih izmena…',
    nothingStaged: 'Prvo indeksirajte izmene',
    failed: 'Pregled nije uspeo',
    note: 'Claudeu se šalje samo indeksirani diff. Njegove napomene su smernice: proverite ih pre ispravki.',
    truncated: {
      one: '{count} fajl je pregledan samo kao sažetak (diff je predugačak): {files}',
      few: '{count} fajla su pregledana samo kao sažetak (diff je predugačak): {files}',
      other: '{count} fajlova je pregledano samo kao sažetak (diff je predugačak): {files}',
    },
  },
  conflicts: {
    action: 'Predloži uz AI',
    actionTitle: 'Claude predlaže razrešenje za svaki konflikt u fajlu',
    stop: 'Zaustavi',
    choice: 'AI',
    choiceTitle: 'Zadrži predlog AI-ja',
    acceptAll: 'Zadrži predloge AI-ja',
    proposal: 'Predlog AI-ja',
    writing: 'Analiza konflikata…',
    failed: 'Predlog razrešenja nije uspeo',
    none: 'Nije primljen upotrebljiv predlog',
    omitted: {
      one: '{count} konflikt je predugačak i nije poslat: razrešite ga ručno.',
      few: '{count} konflikta su predugačka i nisu poslata: razrešite ih ručno.',
      other: '{count} konflikata je predugačko i nije poslato: razrešite ih ručno.',
    },
  },
  write: {
    generate: 'Napiši',
    stop: 'Zaustavi',
    close: 'Zatvori AI pomoć',
    writing: 'Pisanje u toku…',
    setup: 'AI pomoć još nije podešena (dobavljač i API ključ).',
    openSettings: 'Otvori Podešavanja › AI',
  },
  hook: {
    open: 'Napiši uz AI',
    title: 'Šta ovaj hook treba da radi?',
    placeholder:
      'Npr. odbij commit ako indeksirani fajl sadrži „console.log“ — ili, za postojeću skriptu: dodaj proveru formata poruke',
    desc: 'Trenutna skripta i vaš zahtev šalju se izabranom modelu. Njegov predlog zamenjuje sadržaj editora: pregledajte ga pre čuvanja.',
    proposed: 'Skripta koju predlaže AI: pregledajte je pre čuvanja.',
    undo: 'Vrati prethodnu skriptu',
    failed: 'Pisanje skripte nije uspelo',
  },
  doc: {
    open: 'Napiši uz AI',
    skillTitle: 'Šta ovaj skill treba da radi?',
    skillPlaceholder:
      'Npr. pregledaj pull request prema našim konvencijama (testovi, imenovanje, bezbednost) — ili, za postojeći skill: dodaj primer',
    fileTitle: 'Šta ovaj fajl treba da kaže?',
    filePlaceholder:
      'Npr. opiši komande za build i testove i naše konvencije imenovanja — ili: skrati ovaj odeljak',
    desc: 'Trenutni sadržaj i vaš zahtev šalju se izabranom modelu. Njegov predlog zamenjuje tekst editora: pregledajte ga pre čuvanja.',
    proposed: 'Tekst koji predlaže AI: pregledajte ga pre čuvanja.',
    undo: 'Vrati prethodni tekst',
    failed: 'Pisanje nije uspelo',
  },
};
