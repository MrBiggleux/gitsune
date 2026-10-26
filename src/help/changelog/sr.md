# Changelog (srpski)

<!--
  Prevod fajla CHANGELOG.md (piše ga release-please, na francuskom): iste verzije, iste
  sekcije i iste stavke istim redom (proverava src/lib/releaseNotes.test.ts). Verzija koja
  još nije prevedena prikazuje se na francuskom. CHANGELOG.md se nikada ne menja ručno.
-->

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
