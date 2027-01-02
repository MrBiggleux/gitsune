<p align="center">
  <img src="public/gitsune.svg" width="112" alt="Gitsune" />
</p>

<h1 align="center">Gitsune</h1>

<p align="center">
  Elegantan i brz Git klijent za desktop — vizuelna jasnoća GitKraken-a, efikasnost Fork-a.<br />
  Windows · macOS · Linux — ništa drugo ne treba instalirati.
</p>

<p align="center">
  <a href="README.md">English</a> · <a href="README.fr.md">Français</a> · <strong>Srpski</strong>
</p>

---

## Funkcije

- **Početna strana**: nedavni i zakačeni repozitorijumi (grana, izmene, unapred/unazad, poslednji
  commit), statistika (commitovi za 7 i 30 dana, niz uzastopnih dana), mapa aktivnosti za
  12 nedelja, najaktivniji repozitorijumi.
- **Kartice i grupe kartica** kao u Chromium-u: ime, boja, skupljanje, prevlačenje;
  Ctrl+Tab, Ctrl+1…9, Ctrl+W.
- **Graf commitova** obojen po grani, avatari u čvorovima, oznake grana (lokalna i udaljena
  zajedno), tagovi, stash-evi; virtualizovan (desetine hiljada commitova); pretraga po poruci,
  autoru ili SHA.
- **Detalji commita**: poruka, autor i committer, roditelji, izmenjeni fajlovi; **diff**
  objedinjen ili uporedo.
- **Stage** fajl po fajl ili **blok po blok**, odbacivanje bloka, commit (sa „Amend”: izmeni
  poslednji), commit i push.
- **Git operacije**: fetch, pull (merge ili rebase), push (prinudni, uz proveru udaljenog
  stanja), clone, grane (kreiranje, checkout, preimenovanje, brisanje, praćenje), merge
  (`--no-ff`), rebase, cherry-pick, revert, reset (soft, mixed, hard), tagovi, stash-evi,
  remote-ovi, **Git Flow** (kompatibilan sa `git flow`) i **Git LFS**.
- **Konflikti**: traka operacije u toku (Continue, Skip, Abort), pomoćnik za razrešavanje
  konflikt po konflikt (naša, njihova, obe, osnova u diff3), rezultat se može ručno menjati.
- **Više naloga** (GitHub, GitHub Enterprise, Azure DevOps, GitLab, Bitbucket, ostali):
  tokeni se čuvaju u **sistemskom privesku ključeva**, izbor naloga po repozitorijumu; pri
  kloniranju, lista repozitorijuma vaših naloga.
- **SSH**: SSH agent, ključ po nalogu, pravljenje ed25519 ključeva (lozinka ključa u
  privesku ključeva), dodavanje javnog ključa na GitHub.
- **Pull requestovi** (GitHub, Azure DevOps, GitLab): status pregleda (odobren, tražene
  izmene…), detaljne provere (CI), checkout grane.
- **Issues i table** (GitHub, GitLab, Azure Boards, Bitbucket): filtrirana lista (stanje,
  oznake, „Dodeljeni meni”, pretraga), detalji sa komentarima, kreiranje (sa tipom stavke na
  Azure-u i Bitbucket-u), zatvaranje (završen ili neće se raditi), oznake i dodeljene osobe,
  grana za issue; table sa prevlačenjem kartica: GitHub Projects (kolona „Status”), GitLab
  table (liste oznaka) i timske table Azure Boards.
- **Jira** (opciono, Podešavanja › Linkovi i tiketi): Cloud ili Server / Data Center sajtovi,
  naslov, status, tip, prioritet i dodeljena osoba tiketa pomenutih u commitovima; tiketi koji
  su vam dodeljeni u „Moj rad”.
- **Podešavanja repozitorijuma** (u njegovom `.git/config`): glavna grana i **zaštićene
  grane** (katanac, potvrda pre brisanja ili prinudnog push-a); strategija pull-a (merge,
  rebase, samo unapred), prune i automatski fetch posebno za repozitorijum; **potpisivanje
  commitova** OpenPGP, SSH ili X.509 (pronađeni ključevi, test potpisa; potpisani commitovi,
  amend, merge-ovi, cherry-pick i revert, značka „Potpisan”); jezici provere pravopisa,
  konvencija **Conventional Commits** (tipovi, opsezi, „!”, pomoć pri unosu, opciono
  blokiranje), dužina rezimea i šablon poruke; **skrivene grane** u grafu i bočnoj traci
  (`dependabot/*`…), opseg grafa pri otvaranju.
- **Asistent** (AI funkcije uključene): nit razgovora sa **GitHub Copilot CLI** ili
  **Claude Code** na računaru, u worktree-u napravljenom za njega; alati, plan, diffovi i
  dozvole u panelu, priloženi skillovi, lokalna istorija po repozitorijumu i nastavljena sesija.
- **AI asistenti** (podešavanja repozitorijuma): uputstva, skillovi, promptovi i agenti koje
  čitaju Claude, GitHub Copilot, Codex, Cursor, Gemini ili Windsurf (`AGENTS.md`, `CLAUDE.md`,
  `.github/copilot-instructions.md`, `.claude/skills/`…), menjaju se bez commita, prave se iz
  šablona; „jedinstveni izvor”: `CLAUDE.md` uvozi `AGENTS.md`.
- **Deljeni izvori** (Podešavanja): Git repozitorijum (poslednji tag `vX.Y.Z` ili vrh grane)
  ili folder, čak i na mrežnom deljenju, koji timu daje hookove i skillove; lokalna kopija se
  proverava pri pokretanju, pa redovno, dnevnik izmena, automatsko ili predloženo ažuriranje,
  vraćanje na prethodnu verziju; njegovi hookovi mogu da služe kao globalni hookovi, a skillovi
  se postavljaju u `~/.claude/skills`, `~/.copilot/skills` ili `~/.agents/skills`
  (Podešavanja › Skillovi › Globalni). U
  repozitorijumu (stranica „AI asistenti”): skillovi, hookovi i uputstva postavljeni lokalno
  (izuzeti iz Gita) ili deljeni (commitovani), upravljani blokovi u `AGENTS.md` / `CLAUDE.md`;
  ažuriranja se predlažu u baneru, nikad se ne primenjuju bez saglasnosti, konflikti sa diffom.
- **Teme**: Gitsune, Darcula, One Dark, Nord, Solarized, GitHub, IntelliJ…; boja naglaska,
  gustina, font koda; raspored prilagođen i velikim ekranima i uskim prozorima; animacije
  (mogu se isključiti).
- **Linkovi `gitsune://`** za ostale aplikacije paketa (Baku): otvaranje repozitorijuma,
  istorije fajla, commita, blame-a linije, grane (uz potvrdu) ili unapred popunjena poruka
  commita (nikad automatski commitovana).
- **Paleta komandi** (Ctrl+K): radnje, grane, nedavni repozitorijumi, kartice.
- **Ugrađena pomoć** (F1): vodič po temama sa pretragom, prečice na tastaturi, beleške o
  izdanju prikazane posle svakog ažuriranja.

## Razvoj

Preduslovi: Node.js 22 ili noviji, stabilni Rust; na Linuxu, zavisnosti Tauri-ja
(`libwebkit2gtk-4.1-dev librsvg2-dev libdbus-1-dev`); na Windowsu, Visual Studio alati za
C++ kompajliranje i [Strawberry Perl](https://strawberryperl.com/) (OpenSSL, kompajliran sa
aplikacijom za ed25519 SSH ključeve: Perl iz Git for Windows ne odgovara, `OPENSSL_SRC_PERL`
može da ukaže na pravi).

Zajednički kod paketa (GitHub i Jira konektori, HTTP klijent) dolazi iz Bestiaire kita,
podmodul `vendor/bestiaire`: `git clone --recurse-submodules`, ili
`git submodule update --init` posle kloniranja. Repozitorijum kita je javan: ni klonu ni CI-ju
nije potreban token.

```sh
npm install
npm run dev        # samo interfejs u pregledaču, sa demo repozitorijumima
npm run app        # desktop aplikacija (pravi Rust mehanizam)
npm run app:build  # instalacioni programi (ugrađeni Git za LFS preuzima se po potrebi)
```

Provere:

```sh
npm run format:check && npm run lint && npm run typecheck && npm test
cargo fmt --all --check && cargo clippy --workspace --all-targets -- -D warnings && cargo test --workspace
```

### Samostalno objavljivanje verzije (Bestiaire sajt)

Bez kompajliranja na GitHub Actions (i bez potrošenih minuta): `npm run publication`
kompajlira instalacione programe na ovom računaru i priprema folder koji očekuje Bestiaire
sajt (`public/telechargements/gitsune/`); `--release` ih objavljuje i na GitHub-u.

```sh
npm run publication                                  # verzija iz package.json
npm run publication -- --version 0.5.0-beta.1        # predizdanje (package.json se vraća u prethodno stanje)
npm run publication -- --release                     # + GitHub release, pa se sajt ponovo objavljuje
npm run publication -- --sortie ../bestiaire/public/telechargements/gitsune
npm run publication -- --notes-seules
```

- **Rezultat**: `publication/<version>/notes.md` i instalacioni programi (`*-setup.exe`,
  `*.msi`, `*.dmg`, `*.AppImage`, `*.deb`, `*.rpm`), plus `publication/historique.json`,
  beleške svih objavljenih verzija u formatu sajta (dopunjuje se pri svakom objavljivanju,
  uključujući verzije iz `CHANGELOG.md`).
- **Beleške**: odeljak verzije u `CHANGELOG.md` ako postoji, inače commitovi
  (Conventional Commits) od prethodnog taga, raspoređeni kao changelog ostalih aplikacija
  (✨ Novo, 🐛 Ispravke…).
- **Verzija**: `--version` se tokom kompajliranja upisuje u `package.json` i `Cargo.toml`
  (verzija koju prikazuje interfejs i koju vidi ugrađeno ažuriranje), a zatim se ti fajlovi
  vraćaju u prethodno stanje, čak i posle greške ili Ctrl+C.
- **Potpisi ažuriranja**: sa `TAURI_SIGNING_PRIVATE_KEY` (sadržaj ključa) ili
  `TAURI_SIGNING_PRIVATE_KEY_PATH` (njegova putanja), i `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`,
  svaki instalacioni program dobija svoj `.sig`, objavljen pored njega (folder sajta i release).
  Release objavljen na ovaj način nema `latest.json`: ne nudi se kao automatsko ažuriranje.
- **Sistemi**: svaki računar pravi samo svoje instalacione programe; kompajlirajte na svakom
  sistemu, pa spojite foldere (postojeći folder se dopunjuje). Nenumeričko predizdanje
  (`-beta.1`) nema MSI instalacioni program: WiX ga odbija, pravi se samo NSIS instalacioni
  program.
- **`--release`** (GitHub CLI `gh` prijavljen, commit već poslat push-om): release se pravi sa
  instalacionim programima i beleškama (kao predizdanje ako je verzija predizdanje), ili se
  instalacioni programi dodaju postojećem release-u; Bestiaire sajt se obaveštava i ponovo
  objavljuje (`--sans-site` da se to preskoči). Release workflow pravi Windows, macOS (Apple Silicon) i Linux (x64, ARM64) instalacione programe za svaki novi release; ručno pokretanje (Actions › Release › Run workflow: označene platforme, tag release-a koji treba dopuniti) ponovo pravi one koji nisu uspeli. Ne kompajlira ponovo release koji već ima svoje instalacione programe; promenljiva repozitorijuma `PUBLICATION_LOCALE` postavljena na `true` (Settings → Secrets and variables → Actions → Variables) isključuje svako automatsko kompajliranje, dok ručna pokretanja ostaju moguća.
- `--sans-compilation` koristi već kompajlirane instalacione programe; podešavanja posebna za
  aplikaciju su u odeljku `publication` fajla `package.json`;
  `npm run publication -- -h` za sve detalje. Skripta je zajednička aplikacijama
  paketa (preuzeta iz Datanukija).

## Arhitektura

Pogledajte [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md). Ukratko: React interfejs (zustand,
virtualizovane liste, motion) komunicira sa Rust mehanizmom preko Tauri komandi; mehanizam
ugrađuje libgit2 (nije potrebna instalacija Gita) i čuva tajne u sistemskom privesku ključeva.

## Licenca

[GNU GPL v3.0](LICENSE) (`GPL-3.0-only`), © 2026 MrBiggleux. Gitsune se može koristiti,
proučavati, menjati i dalje distribuirati; izmenjena verzija koja se distribuira mora biti pod
istom licencom, sa svojim izvornim kodom. Verzije do 0.9.0 objavljene su pod MIT licencom.
