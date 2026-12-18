# Changelog (srpski)

<!--
  Prevod fajla CHANGELOG.md (piše ga release-please, na francuskom): iste verzije, iste
  sekcije i iste stavke istim redom (proverava src/lib/releaseNotes.test.ts). Verzija koja
  još nije prevedena prikazuje se na francuskom. CHANGELOG.md se nikada ne menja ručno.
-->

## 0.12.0

### ✨ Novosti

- **ažuriranja:** preuzimanje u pozadini dok radite, zatim „Ponovo pokreni i instaliraj”: ažuriranje se instalira na licu mesta na svakom sistemu, uključujući macOS i Linux pakete (`.deb`, `.rpm`)

### 🐛 Ispravke

- **avatari:** committer „GitHub” kod spajanja urađenih na GitHub-u prikazuje logotip GitHub-a, a ne više avatar autora

### 📦 Build i zavisnosti

- **git:** mnogo lakši paketi za macOS i Linux: kopije programa `git` su uklonjene

## 0.11.0

### ✨ Novosti

- **linux:** instalacioni programi za ARM64 (`.deb`, `.rpm`, AppImage), na primer za Linux u virtuelnoj mašini na Mac računaru sa Apple Silicon čipom

### 🐛 Ispravke

- **macos:** git-credential-manager se ponovo pokreće kada je aplikacija potpisana

## 0.10.0

### ✨ Novosti

- **ažuriranja:** Gitsune sada traži svoja ažuriranja u GitHub izdanjima svog repozitorijuma (javni API, bez tokena): nudi se najnovije izdanje sa instalacionim programom za vaš sistem, macOS i Linux čim se njihov objavi, uz proveru SHA-256 kontrolnog zbira i potpisa, beleške svih verzija koje donosi na vašem jeziku, a „Pogledaj na GitHub-u” otvara izdanje
- **izvori:** značka „Ažuriranje za proveru” na traci kartica dok je automatsko ažuriranje deljenog izvora zadržano, otvara njegove detalje; u režimu „Automatska” svaki izvor bira šta se primenjuje bez provere: novi skill-ovi (podrazumevano da), izmenjeni dozvoljeni alati i nove izvršne datoteke (podrazumevano ne), dok se novi hook uvek zadržava, a automatski primenjeno ažuriranje prijavljuje šta dodaje; Podešavanja › Hookovi dobijaju iste kartice Globalni i Posebni kao Skillovi (hookovi izvora postavljeni u izabrane repozitorijume iz prikaza Postavljanja)

### 📦 Build i zavisnosti

- **zavisnosti:** bezbednosne ispravke zavisnosti (zlib koji koristi libgit2, serde_json, tokio, url; vite, cross-spawn i eslint za razvoj)
- **kit:** podmodul Bestiaire ažuriran (licenca MPL-2.0)
- Licenca promenjena sa MIT na GPL-3.0

## 0.9.0

### ✨ Novosti

- Jump List (Windows) i meni u Docku (macOS): desni klik na ikonu Gitsunea za zakačene i nedavne repozitorijume, radne prostore (prikazane rasklopljene na početnom ekranu) i zadatke Otvori repozitorijum, Clone, Napravi repozitorijum i Moj rad; na Windows-u radi i dok je Gitsune zatvoren, a stavka koju uklonite se ne vraća (Podešavanja › Izgled)
- **remotes:** dodavanje remote-a izborom repozitorijuma sa vaših naloga (kartica „Moji repozitorijumi”, kao pri kloniranju; predloženo ime, HTTPS ili SSH kao postojeći remote-ovi) ili unosom njegovog URL-a, a zatim se odmah preuzima; glavni remote (meni remote-a, podešavanja repozitorijuma ili dijalog za dodavanje, označen zvezdicom na bočnoj traci) koristi se za pull request-ove, issue-e, veze „Otvori na…” i stanje hostinga, na primer GitHub za repozitorijum napravljen na Azure DevOps-u; dugme hostinga prikazuje zelenu tačku kada je sve u redu

### 🐛 Ispravke

- **asistent:** dugme režima dozvola prikazuje samo ikonu režima (ime i pomoć u opisu alatke)
- **asistent:** režimi dozvola prikazuju puno ime, sa pomoći ispod
- **engine:** checkout i pull su bezbedni dok drugi proces drži `index.lock` (osvežavanje Gitsunea u pozadini, `git status` editora): Gitsune čeka zaključavanje pre bilo kakvog pisanja, umesto da sve fajlove nove grane ostavi u trenutnim izmenama

## 0.8.0

### ✨ Novosti

- **asistent:** lista „Dozvole” u panelu Asistent, po niti: pitaj svaki put (podrazumevano), prihvati izmene (čitanja, pretrage i izmene fajlova odobravaju se automatski, komande, brisanja i pristup webu i dalje se traže) ili dozvoli sve; automatski odobren zahtev ostaje u niti („Automatski dozvoljeno”), a promena režima odgovara na zahtev na čekanju koji pokriva
- **komande:** svaka skripta repozitorijuma bira gde se pokreće (podešavanja repozitorijuma › Komande): automatski prema tipu — PowerShell (7 ako je instaliran) za `.ps1`, cmd za `.cmd` ili `.bat`, odgovarajući Developer prompt iste instalacije Visual Studija — ili izabrani profil, na primer Developer PowerShell iz Visual Studija; prikazuje se pored skripte u meniju Komande
- **commit:** lista „Bez AI” pored autora u oblasti za commit: Claude, GitHub Copilot, Cursor ili koautor dodat u Podešavanja › Git; poruka dobija odgovarajući red `Co-authored-by`, koji se čuva za sledeće commitove repozitorijuma dok se Gitsune ne zatvori
- Hookovi se pokreću sa PATH-om vašeg login shella (`node`, `npx`, `python`, `dotnet`… pronađeni i kada je Gitsune pokrenut iz Docka); commit koji hook odbije prikazuje njegov izlaz i nudi „Nastavi bez hookova”, a posle „Commit i push” sledi push. „Trenutne izmene” zakačene na vrhu bočne trake. Čišćenje grana briše sa `-D` (grane spojene squash-om, rebase-om ili u glavnu granu sa druge grane), a brisanje nespojene grane nudi „Ipak obriši”. Podmeni Git Flow na lokalnoj grani: započni feature, bugfix, release ili hotfix
- Skrivanje skripte ili komande iz menija Komande, ili pokretanje kao administrator (UAC na Windows-u, `sudo` na macOS-u i Linux-u); istraživač repozitorijuma: stablo fajlova bilo koje revizije (HEAD, grana, tag, commit) sa izabranim fajlom, njegovim blame-om i istorijom, pretraga po imenu, bez diranja radne kopije
- **rebase:** interaktivni rebase iz menija commita ili palete: promena redosleda (prevlačenje, strelice, Alt+↑/↓), preimenovanje, squash, fixup ili brisanje commitova, sa tasterima `p r s f d` kao u `git rebase -i`; sve se računa u memoriji i primenjuje odjednom (konflikt ništa ne menja), upozorenje za već poslate commitove

### 🐛 Ispravke

- **interfejs:** traka za pomeranje dugog stabla više se ne prikazuje preko dijaloga na malom ekranu (macOS)

## 0.7.1

### 🐛 Ispravke

- **potpisivanje:** SSH potpis pronađen kada ga program za potpisivanje ne upiše pored bafera (1Password `op-ssh-sign` na drugom disku: potpis se čeka, čita sa izlaza ili se ponovo pokušava u privremenom folderu sistema)
- **potpisivanje:** SSH potpis pronađen kada ga program za potpisivanje ne upiše pored bafera
- **bezbednost:** Dependabot upozorenja ponovo se čitaju (GitHub više ne prihvata brojeve stranica: straničenje kursorom, ispravljena greška 400)

### 📦 Build i zavisnosti

- **kit:** Dependabot upozorenja straničena kursorom (bestiaire#29)

## 0.7.0

### ✨ Novosti

- **asistent:** pravilo računara `GITSUNE_AI` koje postavlja administrator (`off` isključuje sve AI funkcije, `local` dozvoljava samo lokalni model, bez asistenta); lozinke, tokeni i ključevi maskirani pre slanja agentu i u istoriji (oznaka „Tajne maskirane”); repozitorijum zauzet dok agent radi u radnoj kopiji („Rad asistenta”), osim MCP zahteva koje sam postavlja

### 📦 Build i zavisnosti

- **publikacija:** skripta za objavljivanje zajednička za ceo paket

## 0.6.0

### ✨ Novosti

- **izgled:** veličina interfejsa u procentima, ili ona sistema (Podešavanja › Izgled)
- **asistent:** radnje na kraju zadatka ispod niti — pregled izmena, commit sa popunjenom porukom, pravljenje PR-a, odustajanje — i izbor skillova kucanjem `/` (ime, opseg i opis)
- **asistent:** panel Asistent (dugme ✦, Ctrl+Shift+A): nit razgovora po repozitorijumu sa GitHub Copilot CLI ili Claude Code na vašem računaru, podrazumevano u worktree-ju napravljenom za njega; razmišljanje, plan, alati sa diff-ovima, zahtevi za dozvolu, priloženi skillovi, lokalna istorija i nastavljene sesije
- **rasporedi:** poreklo elemenata koje je postavilo pravilo, oznaka izmena na čekanju
- Spoljni Git za prenose (Podešavanja › Git › „Git pogon”): kloniranje, fetch i fetch deo pull-a mogu ići preko sistemskog ili ugrađenog Gita, koji razrešava delte na svim jezgrima i paralelno izdvaja fajlove, brže na velikom repozitorijumu; Gitsune mu daje akreditive svojih naloga. Nalog po podmodulu (podešavanja repozitorijuma › Remote-ovi), inače nalog remote-a koji deli njegov host i vlasnika. Višestruki izbor izmenjenih fajlova (Ctrl, Shift, folder u stablu) za zajednički stage, unstage ili odbacivanje. Rešavanje konflikata: preostale oznake se prijavljuju pre označavanja fajla kao rešenog, imena grana na izborima „naša” i „njihova”, iste opcije diffa svuda (zanemareni razmaci, nevidljivi simboli, prelom, bojenje), poređenje revizija sa stablom fajlova. Deljeni izvori: skillovi se pronalaze u `.claude/skills`, `.github/skills` i, na zahtev, u potfolderima; Copilot uputstva u `.github/instructions`. Prebrojavanje na serveru prikazano dok kloniranje počinje. CI samo na zahtev, minuti Actions-a čuvaju se za izdanja.
- **mcp:** alati za upis potvrđeni u Gitsune-u: asistenti za kod mogu da traže pravljenje grane, checkout, commit, stash, fetch, pull ili push; Gitsune prikazuje svaki zahtev i ništa se ne radi bez „Dozvoli” (podrazumevano isključeno, Podešavanja › AI › MCP server)
- **readme:** README pri otvaranju repozitorijuma i posle kloniranja na Windows-u, zaglavlja Bezbednost i README usklađena sa ostalim prikazima
- **readme:** README prikazan posle kloniranja, komande se izvršavaju posle potvrde
- **repozitorijum:** panel detalja na dnu, sa diff-om izabrane datoteke (kao u Fork-u)
- **repozitorijum:** jedna operacija u isto vreme po repozitorijumu, push bilo koje grane, čišćenje grana, strelice u listama datoteka i vidljivi stash-ovi
- **bezbednost:** šta grana menja, dependency review, SARIF iz CI-ja i oznake u diff-ovima
- **bezbednost:** prikaz Bezbednost, upozorenja GitHub Advanced Security i SARIF datoteke
- **podešavanja:** uređivači pune visine, ručica između uređivača i liste .gitignore
- **skillovi:** globalni skillovi ili skillovi po repozitorijumu, ~/.agents/skills, izvori koji prate granu
- **izvori:** prikaz „Rasporedi” po radnom prostoru
- **terminal:** drugi terminali, skripte iz package.json i prilagođene komande
- **terminal:** skripte iz potfoldera i datoteke skripti
- **traka alata:** javno stanje hosta (oznaka i detalji), vidljive strelice malih dugmadi
- **traka alata:** bez preklapanja, Git Flow pod Grana, stanja Flow i LFS pored grane
- **ui:** olakšani prikaz bez grafičke kartice ili u udaljenoj radnoj površini (Podešavanja › Izgled: automatski, uključeno, isključeno): bez zamućenja, lakše senke, ukrasne animacije isključene; tečno kucanje u poruci commita, pretrazi istorije i filtru grana.

### 🐛 Ispravke

- **spoljni-git:** nalog repozitorijuma za akreditive, izabrani pogon za svaki fetch
- **spoljni-git:** program za unos prepoznat kada ga Git pokrene (prazni akreditivi)
- **jira:** Jira Cloud tiketi ponovo dostupni iza poslovnog proksija (Zscaler…): opcija „lokalna mreža ili poslovni proksi” nudi se za svaki sajt, a sajt označen kao „Server / Data Center” koji je zapravo Jira Cloud i dalje se čita preko pravog API-ja (staru pretragu je Atlassian uklonio, greška 410); uspešan test veze odmah ponovo preuzima tikete.
- **stash:** objašnjeno sivo dugme Stash, svaki zahtev za stash zabeležen u dnevniku
- **stash:** sadržaj proveren, ništa obrisano van stash-a, opcija za zadržavanje izmena
- **tagovi:** brisanje udaljenog taga i provera lease-a na Windows-u (WinHTTP)
- **tagovi:** brisanje udaljenog taga na Windows-u (WinHTTP), prevedene beleške izdanja 0.6.0

### ⚡ Performanse

- **početna:** rezimei prikazani odmah, izmenjene datoteke brojane zasebno, indeks osvežen
- **stash:** nepraćene datoteke podrazumevano izostavljene, i samo kad je potrebno pre operacije

### 📚 Dokumentacija

- **pomoć:** beleške izdanja 0.6.0 dopunjene na engleskom i srpskom
- **pomoć:** beleške izdanja 0.6.0 prevedene na engleski i srpski

## 0.5.0

### ✨ Novosti

- **links:** duboki linkovi gitsune:// za ostale aplikacije paketa
- GitHub i Jira preko kompleta Bestiaire, prijava na GitHub kodom
- **my-work:** Jira tiketi dodeljeni vama koji još nisu završeni
- **jira:** opcioni Jira konektor: naslov, status, tip, prioritet i dodeljena osoba tiketa pomenutih u commitovima
- **compare:** poređenje dve grane, taga, commita ili stash-a, i izdvajanje fajlova u radnu kopiju (hotfix), kopiranje ili čuvanje patch-a
- **menus:** podešavanja repozitorijuma iz menija kartice, dodavanje remote-a iz menija odeljka Remote-ovi
- **repositories:** ikona po repozitorijumu, iz kataloga ili SVG iz repozitorijuma (podešavanja repozitorijuma › Izgled), u karticama, na početnoj strani i u brzom otvaranju
- **git-flow:** završetak feature, bugfix, release ili hotfix grane iz menija grane
- **tabs:** kartice sa strane, u panelu promenljive širine koji se skuplja na inicijale
- **remotes:** push na izabrani remote, fetch jednog remote-a i pravljenje pull request-a kod njegovog hostinga
- **review:** pregled uporedo i prelom dugih linija
- **AI:** dobavljač „kompatibilan sa OpenAI”, preuzet iz Kodame
- **home:** bedž pregleda na čekanju i obaveštenje o novim zahtevima za pregled
- **home:** prikaz „Moj rad”, grane za push i pull request-ovi sa svih naloga
- **help:** beleške o izdanju na jeziku interfejsa
- **app:** automatska ažuriranja sa sajta Bestiaire i pregled pull request-ova organizacije u Gitsune-u
- **azure:** prijava preko Microsoft Entra ID-a i Windows naloga; pull request-ovi organizacije za GitLab i Azure DevOps
- **branches:** otvaranje grane kod hosta iz njenog menija
- **branches:** označene udaljene grane koje su već spojene
- **accounts:** „Proveri” za Bitbucket, prijavljena nepostojeća Azure organizacija
- **accounts:** filter naziva repozitorijuma po nalogu, za kloniranje i pull request-ove organizacije
- **repository:** pronalaženje i popravka pokvarenih referenci (objekti kojih nema u kopiji)
- **diff:** stage, unstage ili odbacivanje izabranih linija fajla
- **diff:** pretraga u diff-u fajla i u pregledu pull request-a (Ctrl+F)
- **history:** blame, istorija fajla i linije, sa pull request-om iz kog potiču
- **AI:** prikaz GitHub naloga koji koristi Copilot CLI
- **links:** adrese e-pošte u porukama commita su klikabilne
- **tabs:** trenutna grana obrisana na serveru označena u kartici
- **prs:** panel pull request-ova cele organizacije, filtriranih po nazivu repozitorijuma
- **publication:** samostalno objavljivanje verzije za sajt Bestiaire
- **settings:** izvoz i uvoz podešavanja za prelazak na drugi računar
- **review:** stablo fajlova i opcije razmaka u pregledu pull request-a
- **review:** lokalni diff fajlova prevelikih za hosta
- **review:** „pregledani” fajlovi i razdelnik promenljive veličine u pregledu pull request-a
- **review:** pregled pull request-ova u Gitsune-u, uz pomoć AI-ja
- **review:** pregled GitLab merge request-ova i Azure DevOps pull request-ova
- **sources:** jedan zajednički repozitorijum ili po jedan za svaki tip resursa, u karticama Hooks i Skills
- **stash:** promene stash-a, uključujući nepraćene fajlove, i njegove radnje
- **worktrees:** prikaz, pravljenje, otvaranje i brisanje worktree-ova repozitorijuma

### 🐛 Ispravke

- **submodule:** ponovno povezivanje podmodula čija je fascikla izgubila .git vezu
- **diff:** bez preloma linija, horizontalno pomeranje diff-a i pregleda (uporedo takođe) bez odsečenih ili preklopljenih linija
- **diff:** uz „Ignoriši razmake”, Stage hunk, Discard i izbor linija ponovo dostupni: uzimaju se samo prikazane izmene
- **fetch:** automatski fetch više ne zapinje iza servera koji ćuti ili SSH agenta koji čeka (mrežni rok od 90 s, ostale kartice nastavljaju); sa više remote-ova, ostali se preuzimaju i kad jedan ne uspe, uz jasnu poruku za nepoznat SSH ključ hosta
- **tabs:** sa karticama sa strane, panel obaveštenja se otvara pored zvona, a grupe su obojene tačke kad je panel skupljen
- **engine:** odbacivanje fajlova kojima su se promenili samo krajevi linija ili kodiranje
- **signing:** SSH potpisivanje sa 1Password-om instaliranim iz Microsoft Store-a
- **app:** probne verzije prepoznate u beleškama o izdanju i ažuriranjima
- **accounts:** svaki remote se prijavljuje sopstvenim nalogom
- **accounts:** issues i pull request-ovi sa nalogom glavnog remote-a
- **repositories:** prihvataju se repozitorijumi kojima Git već veruje
- **history:** repozitorijum sa referencom na nepostojeći objekat se ipak otvara
- **AI:** nalog Copilot CLI 1.x prepoznat posle prijave
- **AI:** prijava za Copilot CLI kodom umesto preko pregledača
- **engine:** odbijaju se pull ili promena grane koji bi prepisali lokalne izmene
- **security:** tokeni ograničeni na HTTPS i host naloga, upisi bez simboličkih veza, provereni uvoz
- **security:** pokrenuti programi, preusmerenja, lanac objavljivanja i automatski izvori

### ⚡ Performanse

- **surveillance:** ponovo se čita samo ono što se promenilo, razmaknuta ponovna učitavanja i ponovo pročitan diff
- **interface:** uski selektori, graf u memo i posebna oblast poruke
- **interface:** dugačke liste prikazane u delovima, redovi u memo
- **projects:** prevlačenje kartice bez ponovnog iscrtavanja i merenja ostalih
- **engine:** tagovi pročitani odjednom, detalj commita keširan i odbačen kad zastari
- pregled .gitignore, odbacivanje fajlova, izvori, početni ekran, spojene grane i avatari
- **hosts:** ograničeni zahtevi po PR-u, laki režim, paralelan GitHub pregled, Bitbucket bez dupliranja
- **interface:** dugačke liste virtualizovane, odložene pretrage i ponovna čitanja bez suvišnog iscrtavanja
- **engine:** ograničeni prolazi kroz istoriju, paralelni rezimei i komande van glavne niti

### 📦 Build i zavisnosti

- Nadogradnja base64

## 0.4.0 (2026-10-26)

### ✨ Novosti

- **agents:** prikaz Agenti — zadaci Copilotovog cloud agenta i sesije Claude Code-a
- **app:** otvaranje repozitorijuma prevlačenjem foldera na prozor
- **assist:** uređivač skill-ova, pravopis i prekidač AI funkcija
- **assist:** poruke commita koje piše Claude
- **assist:** pregled, objašnjenja, konflikti i dobavljači OpenAI, Gemini i Copilot
- **branches:** brisanje udaljene grane ili taga na serveru
- **conflicts:** spoljni alati za spajanje i AI objašnjenje grane
- **hooks:** biblioteka šablona hook-ova (sortiranje C# using-a i .NET projekata, referenca tiketa, Conventional Commits, tajne…)
- **hooks:** skripte hook-ova napisane uz AI
- **AI:** AI funkcije podrazumevano isključene
- **AI:** dobavljač „Lokalni model” (LM Studio, Ollama, Jan, llama.cpp)
- **issues:** pravljenje GitHub projekta iz Gitsune-a
- **menus:** podmeni Oznake i meni kartica na početnom ekranu
- registar repozitorijuma i Gitsune MCP server
- **ssh:** brisanje SSH ključa iz Podešavanja › SSH ključevi
- **sync:** opcija „Fetch uz pull i push”
- **themes:** podrška za prinudne boje (Windows teme kontrasta)
- **themes:** teme visokog kontrasta (tamna i svetla)
- **ui:** obojeni brojači za pull i push, brojevi centrirani u bedževima

### 🐛 Ispravke

- **home:** naziv dat kartici repozitorijuma koristi se u svim prikazima
- **details:** razdelnik panela detalja stabilan i manje ograničen
- **tabs:** otvoren ili kloniran repozitorijum više ne ulazi u grupu aktivne kartice
- **ui:** radnje bez povratne vrednosti sada uspevaju sa demo mehanizmom

## 0.3.0 (2026-10-24)

### ✨ Novosti

- bogatiji meni kartice, otvaranje kod hosta, potpisivanje za macOS; ispravke za SSH, prozor i administratorski terminal (#25)
- zajednička pravila, po radnom prostoru i po repozitorijumu (0.3.0) (#21)

## 0.2.0 (2026-10-23)

### ✨ Novosti

- **engine:** ugrađeni Git mehanizam (libgit2), ništa drugo ne treba instalirati na Windowsu, macOS-u i Linuxu
- **tabs:** kartice i grupe kartica (naziv, boja, skupljanje), preimenovanje i premeštanje mišem ili tastaturom
- **home:** nedavni i zakačeni repozitorijumi, statistika, mapa aktivnosti i radni prostori
- **palette:** paleta komandi i brzo otvaranje poznatih repozitorijuma
- **graph:** graf commitova obojen po granama i virtualizovan, sa pretragom, avatarima i opsegom po grani
- **graph:** kolona Issues i klikabilne reference tiketa u istoriji
- **diff:** objedinjeni ili uporedni diff, isticanje sintakse, nevidljivi znakovi, stablo fajlova i pre/posle za medije
- **commit:** stage po fajlu ili po bloku, amend, commit pa push i ciljna grana prikazana u zoni commita
- **commit:** Conventional Commits, pravopis, šablon poruke i potpisivanje commitova (OpenPGP, SSH, X.509)
- **branches:** grane, tagovi i stash-evi; merge, rebase, cherry-pick, revert i reset iz menija
- **branches:** praćena grana koja se može menjati, upozorenje kad je obrisana i prepoznavanje spajanja preko squash-a ili rebase-a
- **conflicts:** pomoćnik za rešavanje konflikt po konflikt (naša, njihova, obe, osnova)
- **accounts:** nalozi za GitHub, Azure DevOps, GitLab i Bitbucket, tokeni u sistemskom privesku ključeva i SSH ključevi
- **pr:** pull requestovi sa pregledima, proverama (CI) i stekovima PR-ova
- **issues:** issues i table za GitHub, GitLab, Azure Boards i Bitbucket
- **repository:** podešavanja repozitorijuma: zaštićene i skrivene grane, strategija pull-a, automatski fetch i poruke
- **git-flow:** Git Flow, kompatibilan sa git flow
- **lfs:** Git LFS, uređivači .gitignore i .gitattributes
- **hooks:** hook-ovi za Gitsune operacije, uključivi jedan po jedan, i globalni hook-ovi
- **sources:** deljeni izvori hook-ova, skill-ova i instrukcija za ceo tim
- **AI:** stranica „AI asistenti”: instrukcije, skill-ovi i promptovi za Claude, Copilot, Codex, Cursor…
- **clone:** linkovi „Otvori sa…” hostova i URL iz privremene memorije
- **terminal:** terminal u repozitorijumu, kao administrator na Windowsu
- **notifications:** centar obaveštenja i dnevnik grešaka u fajlovima
- **help:** ugrađena pomoć i beleške o izdanju prikazane posle ažuriranja
- **interface:** svetle i tamne teme, paneli promenljive veličine, interfejs na francuskom, engleskom i srpskom

### 🐛 Ispravke

- **network:** direktna HTTPS identifikacija (WinHTTP) i novi pokušaj posle prekinutog prenosa

### ⚡ Performanse

- inkrementalna istorija po stranicama, keš statusa i prikazi učitani na zahtev
