import type { HelpContent } from './types';

/** Pomoć na srpskom (latinica). */
export const sr: HelpContent = {
  title: 'Pomoć',
  search: 'Pretraži pomoć…',
  noResults: 'Nijedna tema ne odgovara.',
  groups: {
    use: 'Korišćenje Gitsune-a',
    collaborate: 'Rad u timu',
    configure: 'Podešavanje',
    reference: 'Podsetnik',
  },
  copy: 'Kopiraj',
  copied: 'Kopirano',
  shortcuts: {
    head: ['Radnja', 'Prečica'],
    extra: [
      ['Dovrši Conventional Commits tip u rezimeu', 'Tab'],
      ['Checkout grane, apply stash-a (bočna traka)', 'dvoklik'],
      ['Meni grane, commita, fajla ili kartice', 'desni klik'],
      ['Drugi terminali, kao administrator (Windows)', 'strelica ili desni klik na dugme Terminal'],
      ['Zatvori prozor, pomoć, meni ili paletu', 'Esc'],
    ],
  },
  topics: {
    start: {
      title: 'Prvi koraci',
      summary:
        'Otvorite ili klonirajte repozitorijum, snađite se na početnoj, u karticama i paleti.',
      keywords:
        'otvori clone kloniraj kreiraj init repozitorijum početna nedavni zakačeni kartica grupa radni prostor paleta brzo otvaranje oznaka',
      blocks: [
        {
          type: 'p',
          text: 'Gitsune je Git klijent za desktop: svaki repozitorijum se otvara u **kartici** sa svojim grafom, granama i izmenama. Git mehanizam (libgit2) je ugrađen: ništa drugo ne treba instalirati.',
        },
        {
          type: 'steps',
          items: [
            '**Otvorite** postojeći repozitorijum ({key:open}), **klonirajte** ga ({key:clone}) ili **kreirajte** novi pomoću dugmeta **+** na traci kartica. Ili **prevucite** jedan ili više foldera na prozor: jedna kartica po repozitorijumu; folder koji to nije može postati repozitorijum.',
            'Pri kloniranju, kartica **Moji repozitorijumi** prikazuje repozitorijume vaših naloga (vidi [Nalozi i hostovi](#accounts)); kopirani URL se preuzima iz privremene memorije.',
            '**README**: repozitorijum otvoren u novoj kartici (kloniranje, folder, nedavni, paleta…) prikazuje svoj README kao kod hostinga (naslovi, slike, bedževi, tabele; podešavanje „Prikaži README pri otvaranju repozitorijuma”, Podešavanja › Git), i bilo kada iz palete ili menija kartice („Prikaži README”). Veze ka drugim Markdown fajlovima repozitorijuma otvaraju se tu. Blok komandi (bash, PowerShell, cmd…) ima dugme **Kopiraj** i dugme **Pokreni**: komanda, koja se može izmeniti (vrednosti za popunjavanje poput `<vaš-token>` su označene), pokreće se u izabranom terminalu u korenu repozitorijuma, posle sistemske potvrde koja prikazuje njen tačan tekst. Dolazi iz repozitorijuma: prihvatite je samo ako je razumete.',
            'Radite u repozitorijumu: [graf](#graph) u sredini, grane levo ({key:sidebar}), detalji i [trenutne izmene](#changes) desno ({key:details}, {key:changes}). Kada ponestane mesta, traka alata prvo sakriva natpise, a zatim premešta ređe komande (statistika, agenti, issues, pull requests, Pop, Stash, pa folder, terminal i komande) u svoj meni **⋯**. Uz **Podešavanja › Izgled › Panel detalja › Dole**, kao u Fork-u, detalji prelaze ispod grafa, preko cele širine: fajlovi levo, **diff izabranog fajla pored njih** (graf ostaje vidljiv; Esc zatvara diff), a za trenutne izmene zona commit-a desno. Visina i kolone se podešavaju prevlačenjem razdelnika; preniski prozor ih vraća desno.',
          ],
        },
        { type: 'h', text: 'Početna' },
        {
          type: 'list',
          items: [
            '**Nedavni i zakačeni repozitorijumi**: grana, izmenjeni fajlovi, commitovi ispred ili iza, poslednji commit.',
            '**Radni prostori**: dodajte folder u kome čuvate repozitorijume; Gitsune ih pronalazi i prikazuje po strukturi foldera (i u paleti).',
            'Nečitljiv repozitorijum to i kaže: **Folder nije pronađen**, **Pristup odbijen** (direktorijum drugog korisnika na deljenom serveru) ili **Pripada drugom korisniku** (Git ga odbija; otvorite ga da biste mu verovali). Na Windowsu folder napravljen kao administrator pripada grupi Administratori: van administratorske sesije Git ga prihvata samo ako je u `safe.directory`; unos koji Git prepoznaje, a ugrađeni mehanizam ignoriše (druga veličina slova, `folder/*`), prepisuje se u tačnom obliku, bez pitanja.',
            '**Statistika**: commitovi za 7 i 30 dana, niz dana, mapa aktivnosti. Vaše adrese se podešavaju u Podešavanja › Statistika.',
            'Povratak na početnu: {key:home}.',
          ],
        },
        { type: 'h', text: 'Kartice i grupe' },
        {
          type: 'list',
          items: [
            '**Brzo otvaranje** poznatog repozitorijuma: {key:quickOpen}; sledeća kartica: {key:next}; n-ta kartica: {key:goto}; zatvaranje: {key:close}.',
            '**Desni klik** na karticu: preimenujte je, stavite u **grupu** (ime, boja, skupljanje), dodelite joj **oznaku** (Lično, Posao…).',
            'Promena redosleda: prevlačenjem, ili {key:moveTab}.',
            'Značke kartice pokazuju commitove za pull ili push, izmenjene fajlove i konflikte, čak i u pozadini. **Desni klik na karticu**: fetch, pull i push njenog repozitorijuma (i kad nije prikazan), otvaranje na GitHub-u, folder ili terminal, grupa i oznake (podmeniji). Isti meni, bez komandi koje traže otvoren repozitorijum, dobija se desnim klikom na repozitorijum na početnoj strani (nedavni, radni prostori). Ime grane može da se sakrije da bi traka bila lakša (desni klik na traku kartica, ili Podešavanja › Izgled): ostaje u opisu.',
            '**Kartice sa strane** (Podešavanja › Izgled, ili desni klik na traku kartica): vertikalni panel levo, kao u pregledaču, sa pretragom, početnom stranom, karticama i njihovim grupama. Širina se menja povlačenjem ivice; dugme na vrhu ga skuplja na inicijale repozitorijuma (tačka označava šta čeka: pull, push, izmene).',
            '**Ikona repozitorijuma**: podešavanja repozitorijuma › **Izgled** (i desnim klikom na karticu › „Podešavanja repozitorijuma…”): ikona iz kataloga i njena boja, ili **SVG repozitorijuma** (logo projekta, izabran među praćenim fajlovima), prikazani u kartici, na početnoj strani i u brzom otvaranju; kod skupljenih kartica sa strane zamenjuje inicijal. Tu se menja i ime kartice. Grupe tu postaju obojene tačke, sa imenom u opisu.',
          ],
        },
        {
          type: 'tip',
          text: '**Paleta komandi** ({key:palette}) pronalazi sve: radnje repozitorijuma, grane, kartice, nedavne repozitorijume, radne prostore i naloge. Ukucajte nekoliko slova, čak i pomešanim redom.',
        },
      ],
    },
    graph: {
      title: 'Graf i istorija',
      summary: 'Čitajte istoriju, pronađite commit, filtrirajte grane i pogledajte diff.',
      keywords:
        'graf istorija commit pretraga sha autor opseg trenutna grana sakrivene issues kolona diff uporedo objedinjeno cherry-pick revert reset statistika istraživač stablo fajlova fajlovi pregledaj revizija interaktivni rebase redosled squash fixup preimenuj obriši spoji commitovi orig_head',
      blocks: [
        {
          type: 'p',
          text: 'Graf prikazuje commitove svih grana, obojene po grani, sa oznakama grana (lokalna i udaljena zajedno), tagova i stash-eva. Učitava se po stranicama: i repozitorijum sa desetinama hiljada commitova ostaje tečan.',
        },
        {
          type: 'list',
          items: [
            '**Pretraga** po poruci, autoru ili SHA u polju grafa: {key:searchNext} za prelazak sa rezultata na rezultat.',
            '**Opseg**: sve grane, samo trenutna grana, lokalne ili udaljene grane. Desni klik na granu: „Prikaži samo ovu granu”.',
            '**Sakrivene grane** (`dependabot/*`…): podešavaju se u [podešavanjima repozitorijuma](#repoSettings); dugme na bočnoj traci ih pokazuje na trenutak.',
            '**Kolona Issues**: issues koje svaki commit pominje (`#12`, `AB#123`…), sa naslovom i stanjem. Uključuje se u Podešavanja › Izgled.',
          ],
        },
        { type: 'h', text: 'Jedan commit' },
        {
          type: 'list',
          items: [
            '**Izaberite** commit: poruka, autor, roditelji, značka „Potpisan” i izmenjeni fajlovi pojavljuju se desno. Opis se prikazuje kao **Markdown** (liste, `code`, linkovi…); klik na adresu šalje mejl autoru (ili otvara njegov GitHub profil za „noreply” adresu). Prevucite razdelnik ispod poruke da podelite prostor sa listom fajlova.',
            '**Kliknite na fajl** da vidite njegov diff, objedinjen ili uporedo, sa bojenjem sintakse, linijama konteksta, nevidljivim simbolima i **prelomom** dugih linija (inače se prikaz pomera vodoravno: Shift + točkić). {key:diffChange}: sledeća izmena; {key:diffFile}: sledeći fajl; {key:diffBack}: povratak na graf. {key:find}: **pretraga diffa**, uključujući sve linije (ne samo prikazane); {key:findNext} ili Enter / Shift+Enter za prelazak sa rezultata na rezultat, „Aa” za razlikovanje velikih i malih slova, Esc za zatvaranje.',
            '**Desni klik** na commit: checkout, nova grana ili tag ovde, cherry-pick, merge, rebase, revert, reset (soft, mixed, hard), kopiranje SHA ili poruke.',
          ],
        },
        { type: 'h', text: 'Poređenje dve revizije' },
        {
          type: 'list',
          items: [
            '**Uporedite** dve grane, tagove, commitove ili stash-eve: desni klik › „Uporedi sa main” (trenutna grana) ili „Uporedi odavde…”, ili paleta komandi ({key:palette}) › „Uporedi revizije…”. Polja **Od** i **Do** prihvataju i SHA, `stash@{0}` ili `HEAD~3`.',
            '**Direktno** prikazuje sve razlike između njih; **Od razdvajanja**, samo ono što druga donosi od zajedničkog pretka. Diff svakog fajla prikazuje se desno.',
            '**Priprema hotfix-a**: sa grane hotfix-a uporedite je sa granom koja sadrži ispravke, označite potrebne fajlove pa **Izdvoji**: preuzimaju sadržaj iz te revizije, u radnoj kopiji i indeksu, spremni za commit (fajl koji ne postoji u reviziji se briše; Gitsune upozorava ako bi lokalno izmenjeni fajlovi bili zamenjeni).',
            'Za označene fajlove još: **kopiraj putanje**, **kopiraj patch** ili ga **sačuvaj** (primenljiv sa `git apply`).',
          ],
        },
        { type: 'h', text: 'Istraži fajlove' },
        {
          type: 'list',
          items: [
            '**Istraživač**: paleta komandi ({key:palette}) › „Istraži fajlove repozitorijuma”, meni kartice ili repozitorijuma, ili desni klik na commit, granu ili tag › „Istraži fajlove ovde”. Stablo fajlova revizije prikazuje se levo, folder po folder; izabrani fajl desno, sa bojenjem sintakse, pregledom slika, ciljem veze ili commitom podmodula.',
            'Polje **Revizija** prihvata granu, tag, SHA ili `HEAD~3` (prazno: HEAD); prikazani fajl ostaje otvoren ako postoji u novoj reviziji. **Pretraži fajl** pronalazi fajl po imenu u celom stablu (može više reči, Enter otvara prvi). Iz fajla: kopirajte putanju, otvorite **blame** u toj verziji ili **istoriju**. Desni klik na fajl commita › „Prikaži u istraživaču”. Istraživač čita commitove: radna kopija se nikad ne menja.',
          ],
        },
        { type: 'h', text: 'Interaktivni rebase' },
        {
          type: 'list',
          items: [
            '**Interaktivni rebase**: desni klik na commit grane › „Interaktivni rebase odavde…” (taj commit i sledeći), ili paleta ({key:palette}) › „Interaktivni rebase poslednjih commitova…” (oni koji još nisu poslati, inače poslednjih deset). Commitovi su prikazani od najnovijeg do najstarijeg, kao u grafu.',
            'Za svaki commit: **Zadrži**, **Preimenuj** (nova poruka), **Spoji** u zadržani commit odmah ispod (squash: poruke spojene i izmenljive; fixup: samo njegova poruka) ili **Obriši**. Menjajte redosled prevlačenjem ručke, strelicama ili Alt+↑/↓; sa tastature, p, r, s, f i d biraju akciju, kao u `git rebase -i`.',
            'Gitsune sve izračunava bez diranja grane i fajlova, pa primenjuje odjednom. Ako se commit više ne primenjuje na novom mestu, **ništa se ne menja**: prikazuju se konflikt i njegovi fajlovi, a lista ostaje izmenljiva. Prethodna verzija ostaje dostupna kao `ORIG_HEAD`. Oblak označava već poslate commitove: njihovo prepisivanje zahteva prinudni push (force-with-lease). Izvršavaju se hookovi `pre-rebase`, `commit-msg` i `post-rewrite`; commitovi se potpisuju ako repozitorijum to traži.',
          ],
        },
        {
          type: 'tip',
          text: '**Statistika** repozitorijuma (aktivnost, autori, radni sati, po grani) otvara se iz palete ({key:palette}, „Statistika”).',
        },
      ],
    },
    changes: {
      title: 'Izmene i commitovi',
      summary: 'Stage-ujte fajlove ili blokove, napišite poruku, commit i push.',
      keywords:
        'stage unstage hunk blok linija linije izbor delimično odbaci commit amend poruka rezime konvencija conventional commits ai claude veštačka inteligencija pravopis šablon potpis push',
      blocks: [
        {
          type: 'p',
          text: '**Trenutne izmene** ({key:changes}) pojavljuju se na vrhu grafa i u desnom panelu: **unstaged** fajlovi s jedne strane, **staged** (spremni za commit) s druge.',
        },
        {
          type: 'steps',
          items: [
            '**Stage-ujte** fajl (dugme pri prelasku mišem ili desni klik), više odjednom (**Ctrl + klik** za dodavanje ili uklanjanje fajla, **Shift + klik** za opseg, Ctrl ili Shift + klik na folder u stablu za ceo njegov sadržaj; zaglavlje i desni klik tada nude „Stage N izabrana fajla”), sve odjednom („Stage all”), ili samo neke **blokove** iz diff-a fajla („Stage hunk”). Uz **Ignoriši razmake**, Stage hunk, Discard i izbor linija uzimaju samo prikazane izmene: one koje menjaju samo razmake ostaju gde jesu.',
            '**Liniju po liniju**: u diff-u izmenjenog fajla kliknite u marginu (brojevi linija) dodatih ili obrisanih linija koje uzimate; **Shift+klik** bira opseg, **prevlačenje** uzima više njih. Traka na dnu tada nudi „Stage linija”, „Unstage linija” na staged strani, ili „Odbaci linije”; desni klik na liniju za samo tu liniju. Esc poništava izbor.',
            '**Napišite rezime** commita, pa opcioni opis (Markdown je dozvoljen). Zona commita prikazuje ciljnu granu; katanac označava zaštićenu granu.',
            '**Commit** ({key:commit}), ili „Commit, pa push” odjednom. „Amend” zamenjuje poslednji commit.',
            '**AI koautor** (lista „Bez AI” desno od autora): Claude, GitHub Copilot, Cursor, ili koautor dodat u Podešavanja › Git („Ime <adresa>”, za Codex, Gemini…). Poruka dobija red `Co-authored-by`, koji GitHub, GitLab i Azure DevOps prikazuju uz commit. Izbor se čuva za sledeće commitove repozitorijuma, dok se Gitsune ne zatvori.',
          ],
        },
        {
          type: 'list',
          items: [
            '**Odbacivanje** izmene (fajla, bloka ili linija) traži potvrdu: ona se gubi. Fajl kome su se promenili samo krajevi linija (CRLF / LF), kodiranje ili dozvole takođe se može odbaciti: ponovo se upisuje iz indeksa.',
            '**Conventional Commits**: ako repozitorijum prati konvenciju (vidi [podešavanja repozitorijuma](#repoSettings)), rezime se proverava, a Tab dovršava predloženi tip.',
            '**Poruka koju piše AI**: dugme ✦ u rezimeu piše poruku na osnovu indeksiranog diffa i stila poslednjih commit-ova (uključujući konvenciju repozitorijuma); drugi klik je zaustavlja. Dugme lupe, pored Amend, **pregleda** indeksirane izmene pre commit-a. Vidi [AI pomoć](#assist).',
            '**Provera pravopisa**: podvučene reči, desni klik za predloge ili dodavanje u rečnik. Jezici u Podešavanja › Pravopis (ili po repozitorijumu).',
            '**Potpisivanje** commitova (OpenPGP, SSH, X.509): uključuje se u podešavanjima repozitorijuma, odeljak Potpisivanje.',
            '**Pokvarene reference**: grana (često udaljena) ili tag koji pokazuje na komit koji nedostaje u kopiji (prekinut fetch, delimičan klon, nedostajući folder `alternates`, oštećen repozitorijum) više ne sprečava otvaranje repozitorijuma; baner to javlja, a **Popravi** je uklanja pa radi fetch (udaljene grane se vraćaju). Paleta nudi i „Proveri repozitorijum”. Pokvarena trenutna grana ne može se ukloniti: promenite granu, pa fetch, ili ponovo klonirajte.',
            '**Stash**: sklonite izmene (dugme Stash na traci alata) i vratite ih kasnije (Pop, ili dvoklik na bočnoj traci). **Klik** na stash (bočna traka ili graf) prikazuje njegove izmene, uključujući nepraćene fajlove, i diff svakog fajla; Apply, Pop i Drop su iznad liste. Prozor za stash nudi i **Zadrži izmene u trenutnim izmenama** (podrazumevano isključeno): stash čuva kopiju, a radna kopija se ne menja. Gitsune proverava šta stash sadrži: javlja koliko je fajlova uzeto, uklanja prazan stash bez ikakvih izmena i ukazuje na fajlove koji nisu uzeti (ostaju u trenutnim izmenama, nikad se ne brišu).',
            '**Izabrani stash** je istaknut na bočnoj traci, sa starošću i brojem (#0: najnoviji): više stash-eva sa istom porukom („temp”, „wip”) razlikuju se na prvi pogled.',
            '**Nepraćeni fajlovi**: podrazumevano nisu uključeni u stash, kao kod `git stash` (prozor prikazuje njihov broj). Nepraćeni folder se uzima u celini pa briše: za keš alata koji nije u .gitignore (`.angular/`, `dist/`), stash i pop postaju veoma spori, bolje ga je dodati u .gitignore. „Skloni i pokušaj ponovo” uključuje nepraćene fajlove samo ako je neki od njih u pitanju.',
            '**Tastaturom**: posle klika u listi fajlova (trenutne izmene, commit, stash), **Gore** i **Dole** otvaraju susedni fajl i njegov diff, **Home** i **End** prvi i poslednji.',
          ],
        },
        {
          type: 'tip',
          text: 'Broj dodatih i obrisanih linija po fajlu je podrazumevano isključen (brže na velikim repozitorijumima): Podešavanja › Izgled, „Broj izmenjenih linija”.',
        },
      ],
    },
    branches: {
      title: 'Grane i tagovi',
      summary: 'Kreirajte, pratite, spajajte, rebase-ujte i čistite grane.',
      keywords:
        'grana checkout kreiraj preimenuj obriši praćena upstream praćenje merge rebase squash spojena zaštićena tag stash čišćenje glavna worktree radna kopija agent',
      blocks: [
        {
          type: 'p',
          text: 'Bočna traka ({key:sidebar}) prikazuje lokalne grane, remote-ove, pull requestove, issues, podmodule, tagove i stash-eve. **Dvoklik** na granu za checkout; **desni klik** za sve radnje, uključujući **Otvori na GitHub** (ili GitLab, Azure DevOps, Bitbucket): stranica grane kod hosta njenog remote-a (samo objavljena grana). **Desni klik na naslov sekcije** je sakriva (ili ponovo prikazuje neku); prikazane sekcije su i u [Podešavanja › Izgled](#settings).',
        },
        {
          type: 'list',
          items: [
            '**Kreiranje** grane: dugme **Grana** na traci alata, ili „Nova grana ovde…” na commitu.',
            '**Push** iz menija bilo koje lokalne grane, ne samo trenutne: na njenu praćenu granu, ili **objavljena** na glavni remote (zatim je prati).',
            '**Čišćenje lokalnih grana** (desni klik na naslov „Lokalne grane”, meni dugmeta Grana ili paleta): grane spojene u glavnu granu (podrazumevano označene) i one čija je udaljena grana obrisana (označite ih ako njihov rad nije spojen), brišu se odjednom. Ni trenutna grana ni glavne grane nisu ponuđene. Brisanje je prinudno (`-D`): briše se i grana spojena squash-om ili rebase-om, ili u glavnu granu dok ste na drugoj grani.',
            '**Praćena grana** (upstream): menja se preko „Praćena grana…”; njeni commitovi za pull ili push prikazani su pored imena. Pri brisanju lokalne grane, polje za potvrdu (neoznačeno) briše i njenu praćenu granu na serveru.',
            '**Merge** (i `--no-ff`) i **rebase** iz menija grane; konflikt otvara [pomoćnika za razrešavanje](#conflicts).',
            '**Tagovi**: „Novi tag ovde…” na commitu, pa „Push tagova”. Pri brisanju taga, polje za potvrdu (neoznačeno) ga briše i na serveru.',
          ],
        },
        { type: 'h', text: 'Posle spajanja pull requesta' },
        {
          type: 'list',
          items: [
            'Kada je **praćena grana obrisana** na serveru, traka nudi prelazak na glavnu granu i njeno ažuriranje, a zatim brisanje stare grane.',
            'Gitsune prepoznaje spajanja **squash-om** i **rebase-om**: grana je označena kao „spojena”, a njen meni nudi „Obriši (spojena u main)”. Opcija **Spojene udaljene grane** (Podešavanja › Izgled, podrazumevano isključena jer je skuplja): ista ikona na udaljenim granama već spojenim u glavnu granu njihovog remote-a, za brisanje sa servera.',
            '**Zaštićene grane** (podešavanja repozitorijuma, ili [zajednička pravila](#repoSettings) za sve repozitorijume ili radni prostor) imaju katanac: Gitsune traži potvrdu pre njihovog brisanja ili force push-a.',
          ],
        },
        { type: 'h', text: 'Worktree-ovi' },
        {
          type: 'list',
          items: [
            '**Worktree** je druga radna kopija istog repozitorijuma, na sopstvenoj grani: pregledajte PR, ispravite hitnu grešku ili pustite AI agenta da radi, bez napuštanja svoje grane i bez stash-ovanja izmena.',
            'Odeljak **Worktree-ovi** u bočnoj traci ih prikazuje sa granom: glavna kopija, worktree-ovi koje je napravio agent (Claude Code, Codex…: ikonica robota), fascikla koja nije pronađena (za čišćenje). **Dvostruki klik**: otvori u kartici; **desni klik**: fascikla, terminal, zaključavanje, brisanje.',
            '**Pravljenje**: dugme **+** odeljka, „Novi worktree na ovoj grani…” u meniju grane, ili „Pregledaj u worktree-u…” na pull request-u. Udaljena grana daje lokalnu granu koja je prati; fascikla se predlaže pored repozitorijuma (`<repozitorijum>.worktrees/<grana>`).',
            '**Brisanje** uklanja fasciklu, ne granu; ako ostanu izmene koje nisu commit-ovane, druga potvrda to jasno kaže. **Zaključan** worktree se ne briše niti čisti.',
            'Grana izvučena u drugom worktree-u ima malu ikonicu: Git ne dozvoljava da se izvuče dva puta.',
          ],
        },
        {
          type: 'tip',
          text: 'Za model grana feature / release / hotfix, vidi [Git Flow](#flow).',
        },
      ],
    },
    conflicts: {
      title: 'Razrešavanje konflikata',
      summary: 'Završite merge, rebase ili cherry-pick koji su prekinuli konflikti.',
      keywords:
        'konflikt merge rebase cherry-pick revert continue skip abort naša njihova obe osnova diff3 razrešavanje winmerge beyond compare araxis kdiff3 meld',
      blocks: [
        {
          type: 'p',
          text: 'Kada se operacija zaustavi na konfliktima, **traka** iznad grafa to javlja, sa brojem fajlova za razrešavanje i dugmadima **Razreši**, **Continue**, **Skip** (rebase) i **Abort**.',
        },
        {
          type: 'steps',
          items: [
            '**Razreši** otvara pomoćnika, fajl po fajl i konflikt po konflikt.',
            'Za svaki konflikt izaberite **našu** (trenutna grana), **njihovu** (spajana ili ponovo primenjena grana), **obe** (bilo kojim redom) ili **osnovu**; dugmad nose ime svake grane. Rezultat ostaje ručno izmenljiv; ako i dalje sadrži oznake `<<<<<<<` / `>>>>>>>`, Gitsune upozorava pre nego što ga označi kao rešen. Iste opcije kao kod diffova: zanemareni razmaci, nevidljivi simboli, prelom redova, bojenje.',
            '**Spoljni alat**: sa alatom za spajanje izabranim u Podešavanja › Git (WinMerge, Beyond Compare, Araxis Merge, KDiff3, Meld, P4Merge, Sublime Merge, VS Code… ili drugi sa svojim argumentima), „Otvori u…“ tamo razrešava fajl; kad se zatvori, Gitsune čita rezultat i nudi da ga označi kao razrešen.',
            '**Predloži uz AI**: po jedan predlog za svaki konflikt, sa objašnjenjem, dodaje se izborima (dugme **AI**); „Zadrži predloge AI-ja“ ih uzima sve, za pregled u rezultatu ([AI pomoć](#assist)).',
            'Razrešen fajl je staged. Kada je sve razrešeno, **Continue** završava operaciju (merge commit, sledeći korak rebase-a…).',
          ],
        },
        {
          type: 'tip',
          text: '**Abort** vraća repozitorijum u stanje pre operacije: ništa što je commitovano se ne gubi.',
        },
      ],
    },
    history: {
      title: 'Blame i istorija',
      summary: 'Ko je napisao svaku liniju, commit-ovi fajla i verzije jedne linije.',
      keywords:
        'blame anotacija autor linija istorija fajl log follow preimenovanje pull request pr poreklo prethodna verzija',
      blocks: [
        {
          type: 'p',
          text: 'Iz **desnog klika** na fajl (tekuće izmene ili detalj commit-a), ili dugmadi u zaglavlju njegovog diff-a: **Blame** i **Istorija fajla**.',
        },
        {
          type: 'list',
          items: [
            '**Blame**: za svaki blok linija autor, commit i datum; obojena traka je jača što je izmena novija. Linije koje još nisu commit-ovane su označene. Klik otvara karticu commit-a: poruka, autor, **pull request porekla** (traži se na GitHub-u ili GitLab-u samo za taj commit), „Prikaži u grafu”, „Diff fajla”.',
            '**Blame pre ovog commit-a**: anotira prethodnu verziju (prateći preimenovanje), da se korak po korak vraća u prošlost.',
            '**Istorija ove linije** (desni klik na liniju): njene uzastopne verzije, od najnovije do one koja ju je stvorila, i kroz umetanja iznad nje ili preimenovanje fajla.',
            '**Istorija fajla**: commit-ovi tekuće grane koji ga menjaju, sa diff-om svakog; „Prati preimenovanja” nastavlja pod prethodnim imenom. Lista se učitava stranicu po stranicu pri pomeranju naniže.',
          ],
        },
        {
          type: 'tip',
          text: 'Reference `#123` u poruci commit-a su klikabilne: pull request spojen sa „squash” se tu često pominje.',
        },
      ],
    },
    remotes: {
      title: 'Fetch, pull i push',
      summary: 'Preuzimajte i šaljite commitove, podesite strategiju pull-a i automatski fetch.',
      keywords:
        'remote fetch pull push preuzimanje rebase merge samo unapred ff-only force push force-with-lease prune automatski pozadina glavni primarni dodaj remote',
      blocks: [
        {
          type: 'list',
          items: [
            '**Fetch** preuzima novosti sa svih remote-ova (uz uklanjanje obrisanih grana); **Pull** ih unosi u trenutnu granu; **Push** šalje vaše commitove.',
            '**Jedna operacija u isto vreme** po repozitorijumu: tokom pull-a, push-a, fetch-a, stash-a, checkout-a…, njeno dugme se vrti, a ostale komande čekaju; operacija pokrenuta u međuvremenu se odbija uz poruku, a polu-upisani fajlovi se ne prikazuju u trenutnim izmenama. Automatski fetch ništa ne blokira: tražena operacija sačeka da se završi.',
            '**Stanje hostinga**: dugme GitHub (Bitbucket, Azure DevOps, GitLab.com) desno na traci alata nosi obojenu tačku prema stanju (zeleno: sve je u redu, žuto: usporenje, narandžasto: delimičan prekid, crveno: veliki prekid, plavo: održavanje). Njegova strelica prikazuje tekuće incidente, pogođene servise i vezu ka stranici stanja. Javna stranica se čita bez naloga, najviše na svakih 5 minuta, i samo dok je prikazan repozitorijum tog hostinga; neuspeli fetch, pull ili push to pominje. Nema stanja za samostalno hostovan server (GitHub Enterprise Server…).',
            '**Strategija pull-a**: merge, rebase ili samo unapred. Globalno u Podešavanja › Git, ili po repozitorijumu (meni dugmeta Pull, ili [podešavanja repozitorijuma](#repoSettings)).',
            '**Zaštićene lokalne izmene**: pull, merge, checkout (grane ili commita), rebase, cherry-pick, revert ili apply stasha koji bi prepisao lokalno izmenjenu datoteku odbija se bez ikakve izmene, uz spisak datoteka. **Stash i pokušaj ponovo** ih sklanja, ponovo pokreće operaciju, pa ih vraća (pop); u slučaju konflikta stash se čuva.',
            '**Force push**: prvo proverava da se udaljena grana nije pomerila od vašeg poslednjeg fetch-a, da ne biste prepisali tuđi rad.',
            '**Više remote-ova**: „Push na” (meni dugmeta Push, grane ili kartice) šalje granu na izabrani remote; grana bez praćene grane tada prati granu na tom remote-u. Meni dugmeta Fetch preuzima samo jedan remote; „praćen” označava remote praćene grane.',
            '**Napravi pull request** (meni dugmeta Push ili grane): otvara stranicu za pravljenje kod hostinga izabranog remote-a (GitHub, GitLab, Azure DevOps, Bitbucket), ka njegovoj podrazumevanoj grani. Grana se prvo push-uje tamo ako je još nema, ili ako ima commit-ove za push.',
            '**Automatski fetch**: na svakih N minuta, i za kartice u pozadini (njihove značke ostaju ažurne) i kad je prozor umanjen. Podešavanja › Git, ili po repozitorijumu. Repozitorijum sa više remote-ova preuzima sve, čak i kad jedan ne uspe (nedostupan SSH host, odbijen ključ): greška imenuje taj remote. Server koji prestane da odgovara napušta se posle 90 sekundi, bez zadržavanja ostalih kartica; neuspeli automatski fetch čeka sledeći interval. **Fetch svih kartica**: desni klik na traku kartica ili paleta komandi ({key:palette}); „Fetch kartica iz grupe” u meniju grupe. **Fetch uz pull i push** (Podešavanja › Git): pull preuzima sve remote-ove, a posle push-a sledi fetch; u bočnoj traci commitovi za povlačenje (plavo) i za slanje (zeleno) svake grane ostaju ažurni.',
            '**Remote-ovi**: dodajte ih sa bočne trake (dugme + ili desni klik na naslov odeljka), birajući repozitorijum u **Moji repozitorijumi** (lista vaših naloga, kao pri kloniranju: dvostruki klik ga dodaje) ili unoseći njegov URL. Predloženo ime je `origin` ako je slobodno, inače vlasnik repozitorijuma; protokol (HTTPS ili SSH) prati postojeće remote-ove. Novi remote se odmah preuzima (fetch). **Glavni remote**: pull request-ovi, issue-i, veze „Otvori na…”, stanje hostinga i avatari idu preko njega; podrazumevano `origin`, inače prvi hostovani remote. Da bi repozitorijum napravljen na Azure DevOps-u radio sa GitHub-om, desni klik na GitHub remote › **Postavi kao glavni remote** (ili zvezdica u podešavanjima repozitorijuma, ili polje u dijalogu za dodavanje); zvezdica ga označava na bočnoj traci. Izbor se čuva u `.git/config` repozitorijuma (`gitsune.primaryRemote`) i prati remote kada se preimenuje. Njihov nalog se bira u podešavanjima repozitorijuma, odeljak „Remote-ovi i nalozi”. **Otvori na GitHub-u** (Azure DevOps, GitLab…): dugme desno na traci sa alatkama (desni klik za ostale remote-ove), meni kartice ili paleta komandi.',
          ],
        },
        {
          type: 'tip',
          text: 'Prekid mreže tokom prenosa automatski se ponavlja jednom. Detalji grešaka ostaju u centru obaveštenja (zvono) i u dnevniku aplikacije.',
        },
      ],
    },
    accounts: {
      title: 'Nalozi i hostovi',
      summary:
        'GitHub, Azure DevOps, GitLab, Bitbucket: tokeni, SSH ključevi i nalog po repozitorijumu.',
      keywords:
        'nalog github gitlab azure devops bitbucket enterprise token privezak ključeva ssh ključ ed25519 agent identitet autor oauth kod prijava saml sso ograničenje',
      blocks: [
        {
          type: 'p',
          text: 'Dodajte naloge u Podešavanja › **Nalozi** (i preko dugmeta na traci kartica). Tokeni se čuvaju u **sistemskom privesku ključeva**, nikad u fajlu.',
        },
        {
          type: 'list',
          items: [
            '**Više naloga** po hostu: nalog svakog remote-a bira se u podešavanjima repozitorijuma (Remote-ovi), pa dva remote-a na istom hostu mogu koristiti svaki svoj; inače se koristi prvi nalog tog hosta. I **podmoduli** imaju svoj nalog (isti odeljak, ili „Nalog…” u njihovom meniju): inače nalog remote-a repozitorijuma koji deli njihov host i vlasnika, ne nužno nalog `origin`-a. **Proveri pristup**, pri izmeni remote-a, testira URL i nalog bez preuzimanja.',
            '**SSH ključevi** (Podešavanja › SSH ključevi): SSH agent, ključ po nalogu, pravljenje ed25519 ključa (lozinka u privesku ključeva) ili dodavanje postojećeg ključa (`.pub`, ostaje na svom mestu), kopiranje javnog ključa u privremenu memoriju, slanje na GitHub (dozvola tokena „write:public_key”; ako ne uspe, Gitsune nudi da otvori stranicu GitHub-a sa kopiranim ključem). Organizacija sa SSO (SAML): odobrite ključ i token za organizaciju („Configure SSO”). Ikona korpe **briše** ključ sa diska (privatni ključ i `.pub`, posle potvrde), sa lozinkom i vezom sa nalozima.',
            '**GitHub**: lični pristupni token (klasični ili sa preciznim dozvolama), ili, kada je Gitsune nudi, prijava kodom **Prijavi se preko GitHuba** (github.com): kod se kopira i otvara se GitHub stranica; nalepite ga, pa odobrite Gitsune; dobijeni token ide u privezak ključeva, kao lični token. Organizacija zaštićena SAML-om: odobrite token za nju („Configure SSO”), Gitsune to javlja. Dostignuto ograničenje zahteva: Gitsune sačeka pa pokuša ponovo, i upozori vas ako potraje.',
            '**Azure DevOps**: tri načina prijave. **Token (PAT)**; **Microsoft (SSO)** za dev.azure.com: „Prijava preko Microsofta” kopira kod i otvara stranicu za prijavu, gde se prijavljujete poslovnim nalogom (MFA, uslovni pristup); sesija se čuva u privesku ključeva i sama se obnavlja. **Windows nalog** za Azure DevOps Server: adresa servera i putanja kolekcije (`tfs/DefaultCollection`), zatim se koristi vaša Windows sesija (Kerberos ili NTLM), bez lozinke i tokena — samo na Windowsu, preko HTTPS-a.',
            '**Git identitet** (ime i adresa commitova): globalno u Podešavanja › Git, ili po repozitorijumu.',
            'Nedostajući **opseg** tokena (issues, projekti…) prijavljuje se po imenu, da ga dodate kod hosta; za klasični GitHub token, „Proveri” navodi i one koji nedostaju. „Proveri” (GitHub, GitLab, Azure DevOps, Bitbucket) testira token pre čuvanja, popunjava korisničko ime i predlaže javnu adresu naloga; za Bitbucket prvo unesite korisničko ime (lozinka aplikacije) ili adresu naloga (API token).',
          ],
        },
      ],
    },
    pullRequests: {
      title: 'Pull requestovi i issues',
      summary: 'Pratite PR-ove, njihove preglede i provere, upravljajte issues i tablama.',
      keywords:
        'pull request pr pregled review komentar odobri traži izmene nit diskusija razreši ai provere ci stek issues table projects boards azure boards gitlab bitbucket oznake',
      blocks: [
        {
          type: 'list',
          items: [
            '**Pull requestovi** (GitHub, Azure DevOps, GitLab): dugme na traci alata ili bočna traka. Stanje pregleda, detaljne provere (CI), checkout grane, zatvoreni PR-ovi.',
            '**Stekovi**: PR-ovi koji se oslanjaju jedan na drugi su grupisani.',
            '**Moj rad**: akcija početne strane. Levo, grane vaših skorašnjih repozitorijuma koje čekaju push (commit-ovi unapred) ili nikada nisu push-ovane (vaše, još nespojene), i stash-ovi na čekanju; **Push** na tekućoj grani, dvostruki klik otvara repozitorijum. Desno, **vaši otvoreni pull request-ovi** i **zahtevi za pregled**, na svim vašim GitHub, GitLab i Azure DevOps nalozima (nekoliko zahteva po nalogu, čuvaju se 5 minuta; **Osveži** ih ponovo čita). PR se otvara za pregled u Gitsune-u: u svom lokalnom klonu, pronađenom među nedavnim repozitorijumima i radnim prostorima prema njihovim remote-ovima; inače Gitsune nudi da ga klonira (sa pravim nalogom) pa otvara pregled. **Zatraženi pregledi** se proveravaju na svakih 10 minuta: njihov broj se prikazuje kao oznaka na akciji „Moj rad”, a svaki novi zahtev daje obaveštenje (Podešavanja › Git, „Prati zatražene preglede”). Uz povezan Jira sajt (Podešavanja › Linkovi i tiketi), **Jira tiketi dodeljeni vama** koji još nisu završeni prikazuju se ispod grana, od poslednje izmenjenog (klik: otvori u Jiri).',
            '**Pull requestovi organizacije** (GitHub, GitLab, Azure DevOps): radnja **Pull requestovi** na početnoj strani, ili paleta. Izaberite nalog i organizaciju (GitLab **grupu**, sa podgrupama, ili Azure DevOps **projekat**), pa filtrirajte repozitorijume po nazivu (filter se čuva u nalogu, može se menjati i u Nalozima, i primenjuje se na listu repozitorijuma za kloniranje, uz **Prikaži sve** da se zanemari): sadržani tekst ili šablon sa `*` (`tim-*`, `*-api`), više šablona razdvojenih razmakom, `!šablon` za isključivanje. Svi otvoreni pull requestovi zadržanih repozitorijuma prikazuju se u jednoj listi: **Čekaju moj pregled** (označeni narandžastom trakom), **Moji**, nacrti se mogu sakriti, pretraga i sortiranje; klik otvara njegov **pregled u Gitsune-u**, kao u Mom radu (kloniranje se nudi ako ga nema); desni klik za pregledač. Upituju se samo repozitorijumi sa otvorenim PR-ovima, u grupama; lista repozitorijuma se čuva 30 minuta (**Osveži** je ponovo čita). Bez filtera, vrlo velika organizacija se ne čita automatski.',
            '**Pregled PR-a** (GitHub, GitLab, Azure DevOps): dugme **Pregledaj** na kartici, ili njen naslov. Kartica **Razgovor**: opis, komentari, pregledi i niti diskusije (odgovor, razrešavanje, „Prikaži u diffu”). Kartica **Fajlovi**: diff svih fajlova, **objedinjen ili uporedo**, ravna lista ili **stablo** (ista podešavanja kao prikaz diffa i ostale liste), ignorisanje razmaka, nevidljivi simboli i prelom linija iznad liste, širina liste podesiva razdelnikom; {key:find} pretražuje sve fajlove i otvara fajl rezultata ako je bio skupljen; polje **Pregledano** fajla ga skuplja i posivi, za nastavak pregleda kasnije (napredak „pregledano / ukupno” iznad liste): čuva ga GitHub, a za GitLab i Azure DevOps pamti se na ovom računaru; fajl izmenjen u međuvremenu označen je sa **Izmenjeno u međuvremenu**; fajl prevelik za host (bez diffa) prikazuje se dugmetom **Prikaži diff**, izračunat u vašoj kopiji (komitovi PR-a preuzeti fetch-om); **+** pri prelasku preko linije je komentariše (Shift+klik na drugi **+** za opseg). Komentari na linijama ostaju **na čekanju** do **Završi pregled**: sažetak, pa **Komentariši**, **Odobri** ili **Traži izmene** (sažetak obavezan); sve se šalje odjednom. Na sopstvenom PR-u moguć je samo komentar. „Otvorene niti” prikazuje samo nerazrešene niti.',
            '**GitLab**: komentari se šalju kao nacrti objavljeni odjednom, zatim odobrenje; nema „Traži izmene” (nema ga u GitLab API-ju). **Azure DevOps**: „Traži izmene” glasa „Čeka se autor”; diff se računa u lokalnom repozitorijumu: uradite **fetch** ako Gitsune prijavi da nedostaju komitovi.',
            '**Pregledaj PR uz AI** (AI funkcije uključene): AI čita diff, naslov i opis, i predlaže primedbe (blokira, za proveru, predlog) na njihovoj liniji, sa sažetkom. **Dodaj u moj pregled** pretvara jednu u komentar na čekanju, koji se može menjati; sažetak može popuniti sažetak pregleda. Ništa se ne objavljuje bez vas ([AI pomoć](#assist)).',
            '**Issues** (GitHub, GitLab, Azure Boards, Bitbucket): iz palete ({key:palette}, „Issues”): filteri, detalji i komentari, kreiranje, zatvaranje, oznake, zaduženi, grana za issue.',
            '**Table**: GitHub Projects, GitLab table i Azure Boards, sa prevlačenjem kartica. Na GitHubu, **Novi projekat** (dugme +) pravi jedan, povezan sa repozitorijumom, sa kolonama Todo, In Progress i Done (opseg `project`).',
          ],
        },
        {
          type: 'tip',
          text: 'Reference `#12`, `!34`, `AB#12` u porukama commitova postaju linkovi, kao i veb i imejl adrese (otvaraju se u programu za poštu); dodajte svoja pravila (Jira, Linear…) u Podešavanja › Linkovi i tiketi. **Jira konektor** (opciono, isti odeljak): Jira sajt (Cloud ili sopstveni server, token u skladištu ključeva, šalje se samo na adresu za koju je unet: posle promene adrese unesite ga ponovo) pronalazi svoje ključeve (`GSN-42`), a njihove značke prikazuju naslov, status u boji, tip, prioritet i dodeljenu osobu, pri prelasku mišem i u detaljima commita. Za interni Jira server (privatna adresa, `localhost`), ili Jira Cloud iza VPN-a ili poslovnog proksija (Zscaler, Netskope…) koji odgovara privatnom adresom, uključite „Lokalna mreža ili poslovni proksi” u njegovim podešavanjima: u suprotnom Gitsune odbija takve adrese. Sajt označen kao „Server / Data Center” koji je zapravo Jira Cloud i dalje se ispravno čita.',
        },
      ],
    },
    security: {
      title: 'Bezbednost',
      summary:
        'Upozorenja GitHub Advanced Security (code scanning, Dependabot, tajne) i SARIF fajlovi.',
      keywords:
        'bezbednost ghas github advanced security code scanning codeql dependabot zavisnosti ranjivosti secret scanning tajne sarif ci analiza upozorenje dependency review artefakt actions uvedeno ispravljeno diff oznaka',
      blocks: [
        {
          type: 'p',
          text: 'Dugme **Bezbednost** na traci alata (GitHub repozitorijum) ili paleta ({key:palette}) otvara prikaz Bezbednost. Ništa se ne čita sa GitHub-a pre otvaranja; svaka lista se čuva pet minuta, **Osveži** je ponovo čita.',
        },
        {
          type: 'list',
          items: [
            '**Code scanning** (CodeQL ili drugi alat): otvorena upozorenja **ove grane**, **njenog PR-a** (pull request otvoren iz grane) ili **podrazumevane grane**. CodeQL u podrazumevanoj konfiguraciji analizira samo podrazumevanu granu, zaštićene grane i pull request-ove ka njima: radna grana se vidi kroz svoj PR.',
            '**Dependabot**: ranjive zavisnosti podrazumevane grane (paket, savet, manifest).',
            '**Tajne**: objavljene tajne otkrivene u repozitorijumu (često samo za administratore). Gitsune nikada ne čita njihovu vrednost.',
            '**SARIF fajl**: rezultati analize urađene negde drugde, najčešće u CI-ju, dok GitHub Advanced Security nije uključen za repozitorijum. Nedavno otvoreni fajlovi ostaju ponuđeni.',
          ],
        },
        {
          type: 'p',
          text: 'Lista se grupiše po **ozbiljnosti**, **pravilu** ili **fajlu**. Detalji prikazuju poruku, pomoć za pravilo, a za CodeQL i **tok podataka** od izvora do osetljive tačke; klik na lokaciju otvara fajl na pravom redu (blame). Apsolutna putanja iz SARIF-a napravljenog na drugoj mašini svodi se na repozitorijum po imenu njegovog foldera.',
        },
        {
          type: 'list',
          items: [
            '**Šta grana menja**: u code scanning-u, na grani ili njenom PR-u, **Uvedena** prikazuje upozorenja kojih nema na podrazumevanoj grani, **Ispravljena** ona koja grana uklanja (još otvorena na podrazumevanoj grani).',
            '**Dependency review** (Dependabot › Izmene grane): zavisnosti dodate ili uklonjene od ciljne grane PR-a (inače glavne grane), sa licencom i poznatim ranjivostima. Grana mora biti objavljena na GitHub-u.',
            '**CI artefakti** (SARIF fajl): GitHub Actions artefakti grane; Gitsune preuzima izabranu arhivu i spaja njene `.sarif` fajlove u jedan izveštaj.',
            '**U diff-ovima**: kada se upozorenja učitaju (ili se otvori SARIF), oznaka obeležava pogođene linije; klik otvara prikaz Bezbednost na problemu.',
          ],
        },
        {
          type: 'tip',
          text: 'Pristup odbijen: GitHub Advanced Security možda nije uključen za repozitorijum, ili token nema opseg `security_events` (klasični token) ili dozvolu čitanja upozorenja (token sa finim ovlašćenjima); vidite [Naloge](#accounts).',
        },
      ],
    },
    flow: {
      title: 'Git Flow',
      summary: 'Grane feature, release, hotfix i bugfix, kompatibilne sa `git flow`.',
      keywords: 'git flow feature release hotfix bugfix develop započni završi prefiksi',
      blocks: [
        {
          type: 'steps',
          items: [
            '**Inicijalizujte** Git Flow u podešavanjima repozitorijuma, odeljak **Git Flow**: produkciona i razvojna grana, prefiksi (`feature/`, `release/`…).',
            '**Započnite** granu u istom odeljku ili preko strelice dugmeta **Grana** na traci alata: Feature…, Release…, Hotfix… ili Bugfix…, i Završi granu…. Kada je Git Flow aktivan, oznaka **Flow** pored imena grane to pokazuje (grane za razvoj i produkciju u opisu) i otvara isti meni; isto tako oznaka **LFS** označava repozitorijum koji koristi Git LFS i otvara njegova podešavanja.',
            '**Završite je** („Završi granu…”, ili desni klik na granu › „Završi feature…”, „Završi release…”: pojednostavljeni prozor): spajanje u prave grane, tag za release ili hotfix.',
            '**Desni klik na lokalnu granu › Git Flow**: Započni feature…, bugfix…, release… ili hotfix… (prvo one koje polaze od te grane: develop za feature, bugfix i release, produkciona grana za hotfix), i Git Flow podešavanja.',
          ],
        },
        {
          type: 'tip',
          text: 'Konfiguracija je ista kao za `git flow` (odeljak `gitflow` u `.git/config`): oba alata mogu se koristiti naizmenično.',
        },
      ],
    },
    repoSettings: {
      title: 'Podešavanja repozitorijuma',
      summary: 'Podešavanja jednog repozitorijuma, sačuvana u njegovom `.git/config`.',
      keywords:
        'podešavanja repozitorijum identitet remote potpisivanje glavna grana zaštićene preuzimanje graf sakrivene poruke konvencija dužina šablon zajednička pravila radni prostor nasleđivanje includeif gitconfig',
      blocks: [
        {
          type: 'p',
          text: 'Otvorite ih iz palete ({key:palette}, „Podešavanja repozitorijuma…”). Čuvaju se u `.git/config` repozitorijuma: i `git` ih čita.',
        },
        {
          type: 'table',
          head: ['Odeljak', 'Sadržaj'],
          rows: [
            ['Identitet', 'Autor commitova ovog repozitorijuma.'],
            ['Remote-ovi i nalozi', 'URL-ovi remote-ova i nalog za svaki.'],
            ['Potpisivanje', 'Potpisivanje commitova (OpenPGP, SSH, X.509), ključ, test.'],
            ['Grane', 'Glavna grana i **zaštićene grane** (obrasci poput `release/*`).'],
            ['Preuzimanje', 'Strategija pull-a, uklanjanje obrisanih grana, automatski fetch.'],
            ['Git Flow', 'Vidi [Git Flow](#flow).'],
            ['Graf', '**Sakrivene grane** i opseg grafa pri otvaranju.'],
            ['Hookovi', 'Vidi [Hookovi i deljeni izvori](#hooks).'],
            ['.gitignore, .gitattributes, LFS', 'Vidi [Fajlovi i LFS](#files).'],
            [
              'Poruke',
              'Conventional Commits (tipovi, opsezi, blokiranje), dužina rezimea, šablon.',
            ],
            ['AI asistenti', 'Vidi [AI asistenti](#ai).'],
          ],
        },
        { type: 'h', text: 'Zajednička pravila i radni prostori' },
        {
          type: 'p',
          text: 'Zaštićene i skrivene grane, glavna grana, opseg grafa, automatsko preuzimanje, jezici provere pravopisa, konvencija i dužina poruka mogu se definisati i za **sve repozitorijume** (Podešavanja › Zajednička pravila, fajl Gitsune-a koji `~/.gitconfig` uključuje) ili za repozitorijume jednog **radnog prostora** (dugme „Pravila…” u Podešavanja › Git › Radni prostori, fajl koji Git uključuje preko `includeIf`).',
        },
        {
          type: 'list',
          items: [
            '**Liste** (zaštićene, skrivene grane): sabiraju se. Nasleđena vrednost se prikazuje sa svojim nivoom („zajedničko”, „prostor: …”) i menja se na tom nivou.',
            '**Pojedinačne vrednosti** i **konvencija** (tipovi, opsezi i blokiranje zajedno): važi najprecizniji nivo, repozitorijum pa radni prostor pa zajednički; „Nasledi” uzima vrednost višeg nivoa.',
            '**Bez nasleđenih pravila**: isključite „Primeni zajednička pravila i pravila radnog prostora” na vrhu odeljaka (`gitsune.inherit = false`).',
          ],
        },
        {
          type: 'tip',
          text: '„Nasledi” ostavlja da podešavanje prati viši nivo, pa globalnu konfiguraciju Gitsune-a ili Git-a.',
        },
      ],
    },
    hooks: {
      title: 'Hookovi i deljeni izvori',
      summary: 'Skripte koje Git pokreće, deljene između repozitorijuma ili od tima.',
      keywords:
        'hookovi hooks pre-commit commit-msg pre-push husky githooks core.hooksPath globalni deljeni izvori skills tim ažuriranje editor novi hook ai claude šabloni biblioteka using csproj tiket raspoređivanja radni prostori nasleđivanje izuzetak plan',
      blocks: [
        {
          type: 'p',
          text: 'Gitsune pokreće hookove svojih operacija: commit, merge, rebase, checkout, push… Odeljak **Hookovi** u podešavanjima repozitorijuma prikazuje aktivne hookove i one koje repozitorijum donosi (`.githooks/`, `.husky/`…).',
        },
        {
          type: 'list',
          items: [
            '**Povežite** folder sa hookovima (`core.hooksPath`): prate ažuriranja repozitorijuma. **Kopirajte** u `.git/hooks`: zamrznuta kopija.',
            'Svaki hook se uključuje ili isključuje pojedinačno.',
            '**Hook koji odbije** commit ili push: prikazuje se njegov izlaz, a **Nastavi bez hookova** ponavlja operaciju bez hookova koji mogu da odbiju (kao `--no-verify`); posle „Commit i push” sledi push. Hookovi vide PATH vašeg login shella (`node`, `npx`, `python`, `dotnet`…), kao u terminalu, čak i kada je Gitsune pokrenut iz Docka ili Findera.',
            '**Globalni hookovi** (Podešavanja › Hookovi): za sve repozitorijume. Kad je folder izabran ili napravljen, **Novi hook** dodaje jedan (unapred popunjen, izvršni), a olovka otvara editor: bojenje sintakse, predlozi ({key:editorComplete}) za argumente hooka (`$1`…), promenljive, `git` komande i šablone (`if`, `while read`…), čuvanje ({key:editorSave}).',
            '**Šabloni** (editor globalnog hooka): biblioteka čestih hookova, spremnih za upotrebu. .NET: sortiranje `using` direktiva u `.cs` fajlovima i stavki u `.csproj` / `.props` fajlovima (manje konflikata, lakše razrešavanje), provera `dotnet format`. Poruke: obavezna referenca tiketa na početku (`ABC-123`, `AB#123`, `#123`), tiket preuzet iz imena grane, Conventional Commits. Kvalitet: razmaci i markeri konflikta, preveliki fajlovi, tajne. Slanje: zaštićene grane, testovi pre slanja; i izmenjene zavisnosti posle merge-a. Na novom hooku šablon određuje hook i njegovu skriptu; na postojećem se dodaje skripti, u posebnom odeljku. Sortiranje ide preko indeksa: sortira se samo ono što je indeksirano. Neki se podešavaju preko `git config` (obrazac tiketa, najveća veličina, zaštićene grane, komanda testova), navedeno ispod šablona.',
            '**Napiši uz AI** (editor globalnog hooka): opišite šta hook treba da radi ili željenu izmenu; AI piše skriptu vodeći računa o argumentima hooka, i ona stiže u editor. Ništa se ne čuva: pregledajte je, po potrebi vratite prethodnu skriptu, pa sačuvajte ([AI pomoć](#assist)).',
            '**Deljeni izvori** (na vrhu kartica Podešavanja › **Hooks** i Podešavanja › **Skills**): Git repozitorijum ili folder, čak i na mrežnom deljenju, koji timu daje hookove i skillove — zajednički repozitorijum, ili po jedan repozitorijum za svaku vrstu resursa (podešavanje **Korišćeni sadržaj**: hookovi, skillovi ili oba). Namenski repozitorijum može čuvati skillove (`<naziv>/SKILL.md`) ili hookove u korenu; prepoznaje se i izvor organizovan kao projekat (`.claude/skills/`, `.github/skills/`, uputstva u `.github/instructions/`), a opcija **Potfolderi** pronalazi skillove razvrstane po temama (`dotnet/revue/SKILL.md`), pri čemu svaki zadržava ime svog foldera. Svaka kartica prikazuje izvore svoje vrste, zatim korisnikove stavke (globalni hookovi, lični skillovi). Gitsune čuva ažurnu kopiju. Ažuriranja se podrazumevano **predlažu**; u režimu „Automatska” (izričit izbor), verzija se primenjuje, pa se prijavljuje šta dodaje; tri podešavanja izvora biraju šta prolazi bez provere: **novi skill-ovi** (podrazumevano da), izmenjeni **dozvoljeni alati** (`allowed-tools`) i **nove izvršne datoteke** (podrazumevano ne). Verzija koja dodaje hook, ili ono što nije prihvaćeno, predlaže se sa detaljima za proveru: **značka** „Ažuriranje za proveru” ostaje na traci kartica dok se ne primeni i otvara te detalje.',
            '**Globalni ili posebni** (Podešavanja › Skills): kartica **Globalni** instalira skillove u vaše korisničke foldere, važe u svim vašim repozitorijumima bez upisivanja u njih: `~/.claude/skills` (Claude Code), `~/.copilot/skills` (GitHub Copilot u agent režimu: VS Code, Visual Studio, Copilot CLI) i `~/.agents/skills` (folder zajednički za više asistenata, čita ga i Copilot: za njega je dovoljan jedan od ta dva). Kartica **Posebni** raspoređuje u izabrane repozitorijume (`.claude/skills/`, `.github/skills/`…), deljene sa timom kroz commit: prikaz **Raspoređivanja**, ili stranica [AI asistenti](#ai) repozitorijuma. Git izvor prati po izboru **tagove vX.Y.Z** ili **granu** (svaki poslati commit, bez tagova; grane su ponuđene); repozitorijum bez tagova automatski prati svoju podrazumevanu granu, a promena režima ili grane odmah pokreće proveru.',
            '**Globalni ili posebni hookovi** (Podešavanja › Hookovi, iste kartice): kartica **Globalni** podešava folder globalnih hookova, koje Gitsune pokreće u svim vašim repozitorijumima bez upisivanja u njih, a može ga obezbediti izvor (**Koristi kao globalne hookove**). Kartica **Posebni** postavlja hookove izvora u izabrane repozitorijume (prikaz **Postavljanja**, ili stranica [AI asistenti](#ai) repozitorijuma): povezani sa kopijom izvora bez komitovanja (`core.hooksPath`, prate njegova ažuriranja), ili kopirani u `.githooks/` i deljeni kroz komit. Hookovi jednog izvora idu u repozitorijum zajedno; hook repozitorijuma zamenjuje globalni hook istog imena.',
            '**Raspoređivanja po radnom prostoru** (početna › kartica Radni prostori › **Raspoređivanja**, meni ⋯ prostora, paleta, ili Podešavanja › Skills › **Posebni** › **Izaberi repozitorijume…**): za jedan izvor, označite prostor da rasporedite njegove veštine, uputstva i hookove u **sve njegove repozitorijume**, uključujući one koji budu dodati; repozitorijum nasleđuje od svog prostora, a označavanje ili poništavanje stavke na njemu pravi **izuzetak** (oznaka `+1 −1`, **Vrati nasleđeno**), ili ga **isključuje**. Nedavni repozitorijumi van prostora imaju svaki svoje pravilo. Stablo prati foldere prostora (sklopive, svaki sortiran abecedno); prikaz zauzima celu širinu, a kolone se menjaju prevlačenjem razdelnika (dvoklik: podrazumevana veličina). **Pregled** prikazuje isto kao matricu repozitorijumi × stavke. Kolona **Plan** navodi šta će biti dodato ili uklonjeno u svakom repozitorijumu pre **Primeni**; deljene datoteke po izboru idu na novu granu `chore/gitsune-sources-<verzija>`, zatim čekaju commit. Poništavanje svega za prostor uklanja iz njegovih repozitorijuma ono što je pravilo tamo postavilo (da ostane samo globalno raspoređivanje). Pravilo uklanja samo ono što je pravilo postavilo, nikad stavku postavljenu ručno niti datoteku izmenjenu u repozitorijumu (ostaje na mestu, rešava se sa njegove stranice [AI asistenti](#ai)).',
            'Repozitorijum dodat kasnije u prostor koji pokriva pravilo (kloniranje, nova fascikla) nikad se ne menja sam od sebe: **značka** na dugmetu **Raspoređivanja** broji repozitorijume sa izmenama na čekanju i otvara prikaz na izvoru o kom je reč; pregledajte **Plan**, pa **Primeni**. Na stranici [AI asistenti](#ai) repozitorijuma, stavka koju je postavilo pravilo nosi ikonu slojeva i prostor od kog nasleđuje, uz **Otvori u Raspoređivanjima**; ručno uklanjanje nije dovoljno, sledeće **Primeni** je vraća, osim ako repozitorijum ima izuzetak (poništite stavku ili isključite repozitorijum).',
          ],
        },
        {
          type: 'tip',
          text: 'Hook je kod koji se izvršava na vašem računaru: uključite samo one čije poreklo poznajete.',
        },
      ],
    },
    ai: {
      title: 'AI asistenti',
      summary: 'Uputstva, skills i promptovi koje čitaju Claude, Copilot, Codex, Cursor…',
      keywords:
        'ai claude copilot codex cursor gemini windsurf agents.md claude.md skills promptovi uputstva jedinstveni izvor',
      blocks: [
        {
          type: 'p',
          text: 'Odeljak **AI asistenti** u podešavanjima repozitorijuma okuplja fajlove koje čitaju asistenti za kod: `AGENTS.md`, `CLAUDE.md`, `.github/copilot-instructions.md`, `.claude/skills/`…',
        },
        {
          type: 'list',
          items: [
            'Menjajte ih bez napuštanja Gitsune-a, ili ih kreirajte iz šablona.',
            'Padajuće liste na vrhu prikazuju samo fajlove jednog asistenta (podrazumevano **Prikaži sve**) ili jednog tipa (uputstva, veštine, promptovi…); prevucite razdelnik između liste i editora da promenite njihovu veličinu.',
            '**Jedinstveni izvor**: `CLAUDE.md` može da uveze `AGENTS.md`, pa se uputstva pišu jednom.',
            '**Pravopis i AI**: Markdown fajlove proverava pravopis; „Napiši uz AI“ piše ili menja skill, uputstva, prompt ili agenta ([AI pomoć](#assist)).',
            'Iz [deljenog izvora](#hooks): skills, hookovi i uputstva postavljeni lokalno (izuzeti iz Git-a) ili deljeno (commitovani). Uputstva čine **upravljani blok**, koji se ažurira bez diranja ostatka fajla.',
          ],
        },
      ],
    },
    assist: {
      title: 'AI pomoć',
      summary:
        'Poruke commit-a, pregled, objašnjenja, konflikti i hookovi uz Claude, ChatGPT, Gemini, Copilot, lokalni model ili pristupnu tačku kompatibilnu sa OpenAI.',
      keywords:
        'ai mcp server agents agent cloud copilot tâches tasks claude --cloud session claude anthropic openai chatgpt gpt gemini google copilot lokalni local lm studio ollama jan llama.cpp oflajn kompatibilno compatible azure mistral openrouter prolaz api ključ model poruka commit pregled objasni konflikt hook skill pravopis prekidač',
      blocks: [
        {
          type: 'p',
          text: 'Gitsune može da se osloni na model po vašem izboru za pisanje i pregled. Ništa se ne šalje dok dobavljač nije podešen, niti bez vašeg zahteva, i samo ono što je potrebno za zahtev. Ništa se nikada ne commit-uje niti čuva umesto vas: uvek pregledajte predlog. Ove funkcije su podrazumevano isključene: prekidač **AI funkcije** (Podešavanja › AI) ih prikazuje; kad je isključen, sakriva sve što je u vezi sa AI-jem. Administrator ih može podesiti za ceo računar promenljivom okruženja `GITSUNE_AI`: `off` isključuje sve AI funkcije (pomoć, asistent, MCP server), `local` dozvoljava samo lokalni model (bez asistenta i onlajn servisa); Podešavanja › AI to prikazuju.',
        },
        { type: 'h', text: 'Dobavljači (Podešavanja › AI)' },
        {
          type: 'list',
          items: [
            '**Claude** (Anthropic), **ChatGPT** (OpenAI) i **Gemini** (Google): uz API ključ, koji dobavljač naplaćuje po upotrebi, a čuva se u sistemskom privesku ključeva. Po tri modela, od najbržeg do najsposobnijeg, sa cenom.',
            '**GitHub Copilot**: preko GitHub Copilot CLI-ja, koji treba instalirati, pa **Prijavi se**: Gitsune prikazuje jednokratni kod, već kopiran, i otvara GitHub stranicu gde ga treba nalepiti (`copilot login --device-code` u terminalu radi isto); sesija GitHub CLI-ja (`gh`) takođe radi. Podešavanje **Prijava** pokazuje nalog koji će CLI koristiti (`@korisnik`, sesija `gh` ili promenljiva okruženja `GH_TOKEN`…), pročitan na računaru bez zahteva; **Promeni nalog** ponovo pokreće prijavu. Zahtevi se računaju u Copilot pretplatu, ličnu ili poslovnu. Model nema nijedan alat: ništa ne čita i ne menja na računaru.',
            '**Lokalni model**: model koji radi na vašem računaru (ili mreži) uz **LM Studio**, **Ollama**, **Jan**, **llama.cpp** ili bilo koji server kompatibilan sa OpenAI API-jem. Ništa ne napušta računar i ključ nije potreban: izaberite server (adresa se popunjava), pokrenite ga, pa izaberite jedan od modela koje nudi (**Testiraj** ponovo učitava listu). Sporiji je i manje precizan od modela na mreži: Gitsune mu šalje kraći diff; podesite u serveru kontekst od najmanje 8.000 tokena.',
            '**Pristupna tačka kompatibilna sa OpenAI**: servis na mreži koji govori OpenAI „Chat Completions” API (**Azure OpenAI**, **Mistral**, **OpenRouter**, poslovni prolaz…), sa vašim ličnim ključem. Unesite njenu adresu i ključ (čuva se u sistemskom privesku ključeva), pa **Testiraj**: lista njenih modela proverava adresu i ključ; izaberite jedan ili unesite njegov naziv. Zahtev odlazi na tu adresu: cene i čuvanje podataka su kao kod ovog dobavljača.',
          ],
        },
        { type: 'h', text: 'MCP server (asistenti za kod)' },
        {
          type: 'p',
          text: 'Podešavanja › AI › **Gitsune MCP server** (podrazumevano isključen): Claude Code, GitHub Copilot, VS Code ili Cursor tada mogu da pregledaju repozitorijume poznate Gitsune-u — nedavne i radne prostore, pod imenima i oznakama koje ste im dali — uz njihovo stanje, grane i poslednje commitove. Samo za čitanje, i samo te repozitorijume. Komanda ili fajl za kopiranje za svakog asistenta prikazani su ispod prekidača; isključivanje AI funkcija gasi i server. **Alati za upis** (drugi prekidač, podrazumevano isključen): asistent može da traži i pravljenje grane, checkout, commit, stash, fetch, pull, push ili otvaranje repozitorijuma. Gitsune, koji mora biti otvoren, prikazuje svaki zahtev (asistent, repozitorijum, operacija, poruka): ništa se ne radi bez **Dozvoli**; operacija se zatim izvršava u Gitsune-u kao da ste je vi pokrenuli (zaključavanje, obaveštenja), a asistent dobija ono što ste videli.',
        },
        { type: 'h', text: 'Cloud agenti (dugme Agenti na traci alatki)' },
        {
          type: 'list',
          items: [
            '**GitHub Copilot**: zadaci povereni cloud agentu za ovaj repozitorijum (stanje, grana, pull request, sesije sa promptom, modelom i potrošnjom), osvežavaju se na 30 s dok zadatak traje. **Novi zadatak** mu poverava posao: prompt, osnovna grana, model, prilagođeni agent (`.github/agents`), pull request na kraju. GitHub API u pregledu: možda je potreban token sa preciznim dozvolama i dozvolom „Agent tasks”.',
            '**Claude Code**: cloud sesije pronađene u nedavnim commitovima (red `Claude-Session:`), sa granom, PR-om i linkom ka claude.ai — nijedan API ih ne navodi, stanje pratite na claude.ai. **Novi zadatak** › Claude Code otvara terminal na repozitorijumu i pokreće `claude --cloud`: sesija polazi od trenutne grane kakva je na GitHub-u (prvo je pogurajte).',
          ],
        },
        { type: 'h', text: 'Šta AI može' },
        {
          type: 'list',
          items: [
            '**Poruka commit-a**: dugme ✦ u rezimeu, na osnovu indeksiranog diffa i stila poslednjih commit-ova ([Izmene i commit-ovi](#changes)).',
            '**Pregled pre commit-a**: dugme lupe u zoni commit-a; napomene (greške, tajne, ostaci otklanjanja grešaka…) prikazuju se u prozoru, bez ikakvih izmena.',
            '**Pregled pull requesta**: „Pregledaj PR uz AI” u prikazu za pregled; primedbe na njihovoj liniji, za preuzimanje u svoj pregled ([Pull requestovi i issues](#pullRequests)).',
            '**Objasni commit**: dugme ✦ u detaljima commit-a, ili desni klik u grafu; objašnjenje ostaje tokom sesije.',
            '**Objasni granu**: desni klik na granu; AI opisuje njenu svrhu, izmene i stanje u odnosu na glavnu granu, na osnovu commit-ova i diffa od zajedničkog pretka.',
            '**Konflikti**: „Predloži uz AI“ u [pomoćniku za konflikte](#conflicts) dodaje izbor **AI** svakom konfliktu, sa objašnjenjem.',
            '**Hookovi**: „Napiši uz AI“ u editoru [globalnog hooka](#hooks).',
            '**Skillovi**: Podešavanja › Skillovi za vaše lične skillove (`~/.claude/skills`, `~/.copilot/skills`, `~/.agents/skills`, važe u svim repozitorijumima), podešavanja repozitorijuma › [AI asistenti](#ai) za skillove repozitorijuma. Pravopis, Markdown pregled i „Napiši uz AI“.',
          ],
        },
        {
          type: 'tip',
          text: 'Predugačak diff šalje se samo delimično: sažeti fajlovi (lock fajlovi, minifikovani fajlovi, preko granice) se prijavljuju.',
        },
      ],
    },
    assistant: {
      title: 'Asistent (agenti za kod)',
      summary:
        'Nit razgovora sa GitHub Copilot CLI ili Claude Code, na vašem računaru, u worktree-ju napravljenom za njega: alati, plan, dozvole i istorija po repozitorijumu.',
      keywords:
        'asistent agent agenti copilot cli claude code acp nit razgovor worktree grana dozvola alat plan skill skillovi istorija lokalno zadatak',
      blocks: [
        {
          type: 'p',
          text: 'Dugme ✦ desno na traci alata ({key:assistant}), sa uključenim AI funkcijama (Podešavanja › AI). Agent radi na vašem računaru, sa sopstvenom prijavom: Gitsune mu ne daje ni token ni ključ, a istorija niti ostaje na ovom računaru, po repozitorijumu.',
        },
        { type: 'h', text: 'Podržani agenti' },
        {
          type: 'list',
          items: [
            '**GitHub Copilot CLI** (`copilot`), preko ACP protokola: instalirajte ga (`npm install -g @github/copilot`), pa se jednom prijavite sa `copilot login`. Zahtevi se računaju u Copilot pretplatu.',
            '**Claude Code** (`claude`): instalirajte ga sa claude.com/claude-code, pa jednom pokrenite `claude` u terminalu radi prijave (Claude pretplata ili API ključ).',
            'Početni ekran panela prikazuje pronađene agente i njihovu verziju; **Ponovo pročitaj** ih traži ponovo posle instalacije.',
          ],
        },
        { type: 'h', text: 'Nit' },
        {
          type: 'steps',
          items: [
            'Izaberite agenta i opišite zadatak; predlog sa početnog ekrana popunjava polje za unos. Enter šalje, Shift+Enter prelazi u novi red.',
            '**Worktree** (podrazumevano uključen): Gitsune pravi granu `assistant/…` od HEAD-a i njen worktree pored repozitorijuma (`<repozitorijum>.worktrees/assistant-…`). Agent radi tamo: vaša radna kopija ostaje netaknuta. Isključen, radi direktno u repozitorijumu.',
            'Nit prikazuje njegovo razmišljanje, plan, svaki alat (čitanje, pretraga, komanda, izmena sa diff-om) i odgovor u Markdown-u.',
            '**Traži se dozvola**: pre komande ili izmene, agent čeka vaš izbor (Dozvoli, Uvek dozvoli, Odbij), uz diff. Kvadratno dugme prekida tekući krug.',
            '**Dozvole** (lista pored dela slagalice, za prikazanu nit i sledeće): **Pitaj svaki put** (podrazumevano); **Prihvati izmene**: čitanja, pretrage i izmene fajlova se odobravaju automatski, ali se komande, brisanja i pristup webu i dalje traže; **Dozvoli sve**: nema više zahteva, uključujući komande (najbolje samo za nit u worktree-u). Automatski odobrena dozvola ostaje u niti („Automatski dozvoljeno”); promena režima odgovara i na zahtev na čekanju koji pokriva.',
            '**Rad agenta**, na kraju kruga: izmenjene datoteke i commit-ovi worktree-ja. **Pogledaj izmene** otvara worktree u kartici (ili poredi granu sa njenim početkom), **Commit** ga otvara sa naslovom niti kao popunjenom porukom (ništa se ne commit-uje bez vas), **Napravi PR** šalje granu i otvara pravljenje pull request-a, **Odustani** briše nit, worktree i granu.',
          ],
        },
        {
          type: 'p',
          text: '**Skillovi**: otkucajte `/` u polju za unos (`/setup-extension Plaćanja`) — ime, opseg i opis, ↑ ↓ pa Enter — ili koristite dugme sa delićem slagalice da priložite skill zahtevu — skillove repozitorijuma ili lične (Claude, Copilot, Agents), koje je Gitsune rasporedio ili ručno dodate. Agent čita njihov `SKILL.md` pre početka, bez obzira na izabranog agenta.',
        },
        {
          type: 'p',
          text: '**Istorija**: dugme sa satom prikazuje niti repozitorijuma. Nit nastavlja sesiju agenta sledećom porukom, čak i posle ponovnog pokretanja Gitsune-a. **Obriši nit** briše njenu istoriju; ponuđeno polje uklanja i njen worktree, i granu ako agent u nju ništa nije commit-ovao.',
        },
        {
          type: 'tip',
          text: 'Agent radi na vašem računaru sa vašim pravima: pročitajte svaki zahtev za dozvolu, pre svega komande. Worktree ograničava šta dira u repozitorijumu, ne i na ostatku računara. Lozinke, tokeni i ključevi pronađeni u vašim porukama maskiraju se pre slanja (oznaka „Tajne maskirane”) i nikad se ne upisuju u istoriju. Bez worktree-ja, repozitorijum je zauzet dok agent radi („Rad asistenta”): vaše operacije čekaju kraj kruga, osim onih koje sam agent traži preko MCP servera, uz vašu saglasnost.',
        },
      ],
    },
    files: {
      title: 'Fajlovi i LFS',
      summary: '.gitignore, .gitattributes i veliki fajlovi sa Git LFS.',
      keywords:
        'gitignore ignoriši gitattributes eol krajevi linija lfs veliki fajlovi binarni pokazivač',
      blocks: [
        {
          type: 'list',
          items: [
            '**.gitignore**: editor sa šablonima i pregledom obuhvaćenih fajlova, koji ispunjavaju prozor; ručica između njih određuje kako ga dele (i za .gitattributes, dvoklik: podrazumevana veličina). Desni klik na izmenjen fajl: ignorišite njega, njegovu ekstenziju ili folder.',
            '**.gitattributes**: krajevi linija, binarni fajlovi, diff, filteri; vođeni editor u podešavanjima repozitorijuma.',
            '**Git LFS**: veliki binarni fajlovi čuvaju se odvojeno, repozitorijum zadržava samo pokazivač. Odeljak **LFS** upravlja praćenim obrascima, instalacijom filtera, preuzimanjem sadržaja i konverzijom već commitovanih fajlova.',
          ],
        },
        {
          type: 'code',
          title: '.gitattributes',
          code: '*.psd filter=lfs diff=lfs merge=lfs -text\n*.sh text eol=lf',
        },
        {
          type: 'tip',
          text: 'LFS koristi Git ugrađen u instalacije (ili `git-lfs` instaliran na sistemu). Bez njega obrasci ostaju izmenljivi, ali su prenosi isključeni.',
        },
      ],
    },
    tools: {
      title: 'Linkovi, terminali i komande',
      summary:
        '„Otvori sa…” dugmad hostova, kopirani URL, terminali, skripte iz package.json, fajlovi skripti i prilagođene komande.',
      keywords:
        'link kloniranje otvori sa jump list traka zadataka dock macos start meni desni klik x-github-client git-client clipboard privremena memorija url terminal administrator komanda folder duboki linkovi gitsune baku blame istorija poruka terminali powershell pwsh visual studio developer vswhere komandna linija cmd git bash wsl iterm skripte package.json npm pnpm yarn bun fajlovi skripti ps1 cmd bat sh mjs node python podfolderi monorepo prilagođene komande pokreni sakrij administrator podizanje privilegija sudo uac',
      blocks: [
        {
          type: 'list',
          items: [
            '**Linkovi za kloniranje**: dugmad „Otvori sa…” hostova (GitHub Desktop, Azure DevOps…) otvaraju popunjen dijalog za clone. Uključuju se u Podešavanja › Git.',
            '**Privremena memorija**: kopirani URL repozitorijuma (link, stranica repozitorijuma, komanda `git clone`) preuzima se pri otvaranju dijaloga za clone.',
            '**Linkovi `gitsune://`**: druge aplikacije iz paketa (Baku) otvaraju Gitsune na tačno određenom mestu: repozitorijum, istoriju fajla, commit, blame linije, granu ili unapred popunjenu poruku commita. Repozitorijum mora postojati na ovom računaru (apsolutna putanja), a parametri se proveravaju; repozitorijum koji Gitsune još ne poznaje (nema tab, nije među nedavnima niti u radnom prostoru) otvara se tek nakon potvrde, a nepoznat mrežni folder se odbija; checkout ili pravljenje grane traži potvrdu, a popunjena poruka se nikad ne commituje automatski. Ovaj protokol ostaje povezan i kada su linkovi za clone isključeni.',
            '**Jump List** (Windows): desni klik na ikonu Gitsunea na traci zadataka ili u Start meniju: zakačeni i nedavni repozitorijumi, radni prostori (prikazani i otvoreni na početnoj strani) i zadaci Otvori repozitorijum, Clone, Napravi repozitorijum i Moj rad. Bez obzira na to da li je Gitsune otvoren, stavka vodi pravo tamo. Stavka uklonjena sa liste („Ukloni sa ove liste”) se ne vraća: isključivanje pa ponovno uključivanje podešavanja (Podešavanja › Izgled) je vraća. **Na macOS-u** iste stavke su u meniju u **Docku** (desni klik na ikonu) dok je Gitsune otvoren (podešavanje „Meni u Docku”).',
          ],
        },
        { type: 'h', text: 'Terminali' },
        {
          type: 'list',
          items: [
            '**Terminal** u repozitorijumu: {key:terminal}, ili dugme na traci alata. Njegova strelica (ili desni klik) nudi druge instalirane terminale: PowerShell 7, Windows PowerShell, komandnu liniju, Git Bash, WSL i, za svaki pronađeni Visual Studio (vswhere), **Developer PowerShell** i razvojnu komandnu liniju; iTerm na macOS-u, instalirane terminale na Linuksu; i otvaranje kao administrator na Windowsu.',
            '**Podešavanja › Terminal**: terminal koji otvaraju dugme i prečica, na primer Developer PowerShell za projekat koji prevodi C++ ili Rust pomoću MSVC-a i CMake-a.',
          ],
        },
        {
          type: 'p',
          text: 'Za terminal koji nije otkriven, ostavite „Podrazumevani terminal” i unesite njegovu komandu (Podešavanja › Terminal); `{path}` se zamenjuje folderom repozitorijuma:',
        },
        { type: 'code', title: 'Komanda terminala', code: 'wezterm start --cwd {path}' },
        { type: 'h', text: 'Skripte i komande' },
        {
          type: 'list',
          items: [
            'Dugme **Komande** (▶) na traci alata prikazuje skripte iz `package.json` fajlova repozitorijuma, njegove fajlove skripti i vaše prilagođene komande; nudi ih i paleta ({key:palette}). Svaka se izvršava u novom terminalu koji ostaje otvoren: u folderu svog `package.json` ili fajla, inače u folderu repozitorijuma.',
            '**Skripte iz package.json**: pokreću se menadžerom paketa projekta (npm, pnpm, Yarn ili Bun, prema `packageManager` ili fajlu zaključavanja). Dolaze iz repozitorijuma: prvo pokretanje skripte traži sistemsku potvrdu koja prikazuje njenu komandu, i ponovo ako se promeni. Parametri repozitorijuma › Komande: terminal u kome se izvršavaju (Developer PowerShell…).',
            '**Fajlovi skripti**: `.ps1` (PowerShell), `.cmd` i `.bat` (Windows), `.sh` (bash), `.mjs`, `.cjs` i `.js` (Node) i `.py` (Python), pokreću se svojim interpreterom; `.js` i `.py` samo u korenu ili u folderu `scripts`, `tools`, `bin` ili `ci`, bez konfiguracionih fajlova (`*.config.mjs`), testova i šablona. Prvo pokretanje prikazuje početak fajla u sistemskoj potvrdi, i ponovo ako se promeni. Važi politika izvršavanja PowerShell-a: Gitsune je ne zaobilazi.',
            '**Gde se skripta pokreće** (podešavanja repozitorijuma › Komande, lista svake skripte): **Automatski** bira shell koji odgovara njenom tipu (PowerShell, 7 ako je instaliran, za `.ps1`; cmd za `.cmd` ili `.bat`), inače profil skripti repozitorijuma; iz Developer PowerShell-a instalacije Visual Studija, `.cmd` ide u njen Developer Command Prompt. Izaberite drugi profil za skriptu kojoj je potreban, na primer **Developer PowerShell** iz Visual Studija; prikazuje se pored skripte u meniju Komande.',
            '**Podfolderi** (parametri repozitorijuma › Komande, podrazumevano isključeno): `package.json` i fajlovi skripti traže se i u podfolderima, do 6 nivoa, bez fajlova koje `.gitignore` zanemaruje, `node_modules`, skrivenih foldera i podmodula. Zgodno za monorepo: više `package.json` fajlova postaje po jedan podmeni za svaki folder.',
            '**Prilagođene komande**: skripta od više redova (promenljive okruženja, čišćenje, prevođenje…), za sve repozitorijume (Podešavanja › Terminal) ili jedan (parametri repozitorijuma › Komande), koju izvršava ljuska izabranog terminala: PowerShell, komandna linija ili `sh`. Svaka nova ili izmenjena skripta potvrđuje se u sistemskom prozoru: Gitsune pokreće samo ono što ste odobrili.',
            '**Sakrij ili podigni** (parametri repozitorijuma › Komande, i Podešavanja › Terminal za komande svih repozitorijuma): pored svake pronađene skripte i svake komande, **oko** je uklanja iz menija Komande i palete (ostaje na listi, zatamnjena, da biste je ponovo prikazali), a **štit** je pokreće **kao administrator**: upit kontrole korisničkog naloga na Windowsu, `sudo` na macOS-u i Linuxu (lozinka se traži u terminalu). U meniju štit označava te stavke. Prebacivanje prilagođene komande na administratora traži ponovnu potvrdu u sistemskom prozoru.',
          ],
        },
        {
          type: 'code',
          title: 'Prilagođena komanda (PowerShell)',
          code: '$env:CMAKE = "C:\\Program Files\\Microsoft Visual Studio\\18\\Professional\\Common7\\IDE\\CommonExtensions\\Microsoft\\CMake\\CMake\\bin\\cmake.exe"\n$env:LIBCLANG_PATH = "C:\\Program Files\\LLVM\\bin"\ncargo clean -p whisper-rs-sys --release\nnpm run app:build',
        },
        {
          type: 'code',
          title: 'Linkovi gitsune:// (kodirani parametri)',
          code: 'gitsune://open?repo=<repo>\ngitsune://history?repo=<repo>&path=<fajl>\ngitsune://commit?repo=<repo>&sha=<commit>\ngitsune://blame?repo=<repo>&path=<fajl>&line=<linija>\ngitsune://branch?repo=<repo>&name=<grana>&create=1\ngitsune://commit-message?repo=<repo>&message=<message>\ngitsune://workspace?path=<fascikla>\ngitsune://command?id=open-folder|clone|init|my-work',
        },
      ],
    },
    settings: {
      title: 'Podešavanja aplikacije',
      summary: 'Teme, jezik, gustina, pravopis, obaveštenja, prenos na drugi računar.',
      keywords:
        'podešavanja tema tamna svetla visoki kontrast pristupačnost zoom veličina interfejsa uvećaj tekst akcenat gustina font jezik pravopis ai claude api ključ obaveštenja dnevnik gravatar avatari animacije zajednička pravila radni prostor prenos izvoz uvoz rezervna kopija novi računar lakši prikaz sporo seckanje udaljena radna površina rdp virtuelna mašina grafička kartica',
      blocks: [
        {
          type: 'p',
          text: 'Podešavanja: {key:settings}, ili zupčanik na traci kartica.',
        },
        {
          type: 'list',
          items: [
            '**Izgled**: jezik, tamne i svetle teme (Gitsune, Darcula, One Dark, Nord, Solarized, GitHub…), dve teme **visokog kontrasta** za pristupačnost (veoma čitljiv tekst, izražene ivice i fokus tastature), koje se uključuju same kada sistem traži visoki kontrast (podešavanje **Sistemski visoki kontrast**); uz Windows temu kontrasta, Gitsune preuzima njene boje (pozadina, tekst, izbor), a zadržava boje razlika, sintakse i grana, boja akcenta (boja ikone u Gitsune temama, boja teme u ostalima, fiksna u visokom kontrastu), **veličina interfejsa** (u %, ili **Sistem**: veličina teksta podešena u Windowsu ili GNOME-u; {key:zoomIn}, {key:zoomReset} za 100 %), gustina, font koda, ikone fajlova, animacije, **panel detalja** desno ili dole (sa diff-om, kao u Fork-u). **Lakši prikaz**: bez zamućenja, velikih senki i animacija, da sve ostane glatko kada sve crta procesor; **Automatski** ga uključuje bez grafičke kartice (virtuelna mašina, Windows server) ili u sesiji udaljene radne površine, **Uključen** i **Isključen** ga nameću; opis podešavanja kaže šta je otkriveno.',
            '**Oznake**: pravite, preimenujte i bojite oznake koje razvrstavaju vaše repozitorijume (početna, brzo otvaranje, kartice). Oznake, imena kartica i nedavni repozitorijumi čuvaju se u konfiguracionom fajlu i u svakom repozitorijumu (`.git/gitsune`): prate premešten folder i ostaju posle ponovne instalacije.',
            '**Pravopis**: jezici koji se proveravaju u porukama commitova, lični rečnik.',
            '**AI**: prekidač **AI funkcije** (sakrij sve), dobavljač (Claude, ChatGPT, Gemini, GitHub Copilot, lokalni model ili pristupna tačka kompatibilna sa OpenAI), model i API ključ (ili adresa lokalnog servera ili pristupne tačke), čuva se u sistemskom privesku ključeva ([AI pomoć](#assist)).',
            '**Skillovi**: vaši lični skillovi, koje Claude Code i GitHub Copilot čitaju u svim repozitorijumima; oni iz deljenog izvora su samo za čitanje.',
            '**Git**: identitet, pull, automatski fetch, kloniranje, linkovi, radni prostori; terminal i komande za sve repozitorijume u odeljku **Terminal**. Nova komanda terminala, prilagođena komanda ili novi alat za spajanje potvrđuje se u sistemskom prozoru (Gitsune pokreće samo tako dozvoljene programe). „Otvori datoteku” nikada ne pokreće program ili skriptu iz repozitorijuma: Gitsune nudi da je prikaže u fascikli. **Git pogon**: prenosi (kloniranje, fetch, pull) mogu ići preko spoljnog Gita, sistemskog ili ugrađenog, bržeg na velikom repozitorijumu (delte na svim jezgrima, paralelno izdvajanje); sve ostalo ostaje ugrađenom pogonu.',
            '**Zajednička pravila**: zaštićene i skrivene grane, konvencija poruka… za sve repozitorijume ili za one iz jednog radnog prostora ([Podešavanja repozitorijuma](#repoSettings)).',
            '**Linkovi i tiketi**: klikabilne reference ka Jira, Linear…, i opcioni Jira konektor (naslov, status, dodeljena osoba tiketa) ([Pull requestovi i issues](#pullRequests)).',
            '**Prenos**: za prelazak na drugi računar, **Izvezi…** čuva fajl sa označenim delovima (postavke, nalozi, radni prostor, podešavanja repozitorijuma, hook-ovi i izvori), bez ijedne tajne: tokeni, lozinke ključeva i API ključevi ostaju u privesku ključeva. Na drugom računaru, **Izaberi fajl…** prikazuje sadržaj i **fascikle** koje treba upariti (lična fascikla, radni prostori…), koje se mogu menjati; uvoz dodaje naloge, repozitorijume, oznake i radne prostore postojećim, zamenjuje postavke i podešavanja, pa nudi da **ponovo klonira** repozitorijume koji nedostaju, koji dobijaju svoja podešavanja i kartice. Alat za spajanje i komanda terminala izostaju pri prelasku na drugi sistem; zatim unesite tokene dodatih naloga. Sve što pokreće kod (globalni hook-ovi, deljeni izvori, terminal, alat za spajanje, program za potpisivanje, adresa udaljenog lokalnog AI-ja) navedeno je pod **Proverite pre uvoza** i čeka vašu potvrdu; uvezeni izvori nude ažuriranja bez automatske primene. Akreditivi u adresi remote-a (`https://ja:token@…`) se nikada ne izvoze.',
            '**O programu**: verzija i **ažuriranja**, dnevnik aplikacije, prečice i opcija „Prikaži novosti posle ažuriranja”.',
          ],
        },
        {
          type: 'tip',
          text: '**Zvono** na traci kartica čuva istoriju obaveštenja (uključujući greške, sa repozitorijumom na koji se odnose).',
        },
      ],
    },
    shortcuts: {
      title: 'Prečice na tastaturi',
      summary: 'Svi tasteri, prilagođeni vašem sistemu.',
      keywords: 'tastatura tasteri prečica ctrl cmd f1',
      blocks: [
        {
          type: 'p',
          text: 'Na macOS-u Ctrl postaje ⌘. Prečice su navedene i u Podešavanja › O programu.',
        },
        { type: 'shortcuts' },
      ],
    },
    releases: {
      title: 'Beleške o izdanjima',
      summary: 'Promene u svakoj verziji Gitsune-a.',
      keywords: 'beleške o izdanjima novosti changelog ažuriranje ispravke',
      blocks: [
        {
          type: 'p',
          text: 'Posle ažuriranja, Gitsune jednom otvara ove beleške. **Zatvori** ih čuva za sledeće ažuriranje; **Zatvori i ne prikazuj više** ih isključuje: ponovo ih uključite u Podešavanja › O programu, „Prikaži novosti posle ažuriranja”.',
        },
        {
          type: 'p',
          text: '**Ažuriranja**: pri pokretanju, pa na svakih 6 sati, Gitsune proverava da li je u **GitHub izdanjima** repozitorijuma objavljena novija verzija sa paketom za vaš sistem (svaki sistem se pravi posebno: verzija se nudi čim se objavi njegov); tada se u traci kartica pojavljuje oznaka „Verzija x.y.z”. Ona otvara beleške verzija koje donosi, na vašem jeziku, i **Preuzmi**: nastavljate da radite, a verzija se čuva samo ako je njen potpis Gitsuneov. **Ponovo pokreni i instaliraj** je zatim postavlja i ponovo pokreće Gitsune (Linux paket `.deb` ili `.rpm` traži administratorsku lozinku). **Preskoči ovu verziju** je više ne nudi. Ručna provera, automatska provera i probne verzije: Podešavanja › O programu. Instalirana probna verzija (`0.5.0-beta.1`) uvek dobija sledeće probne verzije iste verzije, a zatim konačnu verziju.',
        },
        { type: 'releases' },
      ],
    },
  },
  releases: {
    installed: 'Instalirana',
    isNew: 'Novo',
    note: '',
    untranslated: 'Još nije prevedeno: originalni tekst na engleskom.',
    empty: 'Još nema beležaka o izdanjima.',
    sections: {
      '✨': 'Novosti',
      '🐛': 'Ispravke',
      '⚡': 'Performanse',
      '♻️': 'Refaktorisanje',
      '📚': 'Dokumentacija',
      '📦': 'Build i zavisnosti',
    },
  },
  whatsNew: {
    title: 'Novosti u Gitsune {version}',
    hint: 'Ove beleške ostaju u pomoći ({key:help}), „Beleške o izdanjima”.',
    close: 'Zatvori',
    closeForever: 'Zatvori i ne prikazuj više',
    closeTitle: 'Beleške sledeće verzije prikazaće se posle njenog ažuriranja',
    closeForeverTitle:
      'Ne prikazuj više novosti posle ažuriranja (može se ponovo uključiti u Podešavanja › O programu)',
  },
};
