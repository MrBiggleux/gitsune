<p align="center">
  <img src="public/gitsune.svg" width="112" alt="Gitsune" />
</p>

<h1 align="center">Gitsune</h1>

<p align="center">
  Client Git de bureau élégant et rapide — la clarté visuelle de GitKraken, l’efficacité de Fork.<br />
  Windows · macOS · Linux — rien d’autre à installer.
</p>

<p align="center">
  <a href="README.md">English</a> · <strong>Français</strong> · <a href="README.sr.md">Srpski</a>
</p>

---

## Fonctionnalités

- **Accueil** : dépôts récents et épinglés (branche, changements, avance/retard, dernier commit),
  statistiques (commits sur 7 et 30 jours, série de jours consécutifs), carte d’activité sur
  12 semaines, dépôts les plus actifs.
- **Onglets et groupes d’onglets** à la Chromium : nom, couleur, repli, glisser-déposer ;
  Ctrl+Tab, Ctrl+1…9, Ctrl+W.
- **Graphe des commits** coloré par branche, avatars dans les nœuds, étiquettes de branches
  (locale et distante réunies), tags, remises ; virtualisé (des dizaines de milliers de commits) ;
  recherche par message, auteur ou SHA.
- **Détails d’un commit** : message, auteur et committer, parents, fichiers modifiés ; **diff** en
  ligne ou côte à côte.
- **Indexation** fichier par fichier ou **bloc par bloc**, abandon d’un bloc, commit (avec
  « modifier le dernier »), commit et poussée.
- **Opérations Git** : récupérer, tirer (fusion ou rebase), pousser (forcer avec vérification de
  l’état distant), cloner, branches (créer, extraire, renommer, supprimer, suivre), fusion
  (`--no-ff`), rebase, cherry-pick, revert, reset (soft, mixed, hard), tags, remises (stash),
  remotes, **Git Flow** (compatible `git flow`) et **Git LFS**.
- **Conflits** : bandeau de l’opération en cours (Continuer, Passer, Annuler), assistant de
  résolution conflit par conflit (la nôtre, la leur, les deux, l’origine en diff3), résultat
  modifiable à la main.
- **Multi-comptes** (GitHub, GitHub Enterprise, Azure DevOps, GitLab, Bitbucket, autres) :
  jetons rangés dans le **trousseau du système**, choix du compte par dépôt ; au clonage, liste des
  dépôts de vos comptes.
- **SSH** : agent SSH, clé par compte, génération de clés ed25519 (phrase de passe dans le
  trousseau), ajout de la clé publique à GitHub.
- **Pull requests** (GitHub, Azure DevOps, GitLab) : statut de relecture (approuvée, changements
  demandés…), vérifications (CI) détaillées, extraction de la branche.
- **Issues et tableaux** (GitHub, GitLab, Azure Boards, Bitbucket) : liste filtrée (état,
  étiquettes, « assignées à moi », recherche), détail avec commentaires, création (avec le type
  d’élément chez Azure et Bitbucket), fermeture (terminée ou non prévue), étiquettes et personnes
  assignées, branche pour une issue ; tableaux avec glisser-déposer des cartes : GitHub Projects
  (colonne « Status »), tableaux GitLab (listes d’étiquettes) et tableaux d’équipe Azure Boards.
- **Jira** (facultatif, Réglages › Liens et tickets) : sites Cloud ou Server / Data Center, titre,
  statut, type, priorité et personne assignée des tickets cités dans les commits ; tickets qui
  vous sont assignés dans « Mon travail ».
- **Paramètres du dépôt** (dans son `.git/config`) : branche principale et **branches
  protégées** (cadenas, confirmation avant suppression ou poussée forcée) ; stratégie de pull
  (fusion, rebase, avance rapide seulement), élagage et récupération automatique propres au
  dépôt ; **signature des commits** OpenPGP, SSH ou X.509 (clés trouvées, test de signature ;
  commits, amend, fusions, cherry-pick et revert signés, badge « Signé ») ; langues du
  correcteur, convention **Conventional Commits** (types, portées, « ! », aide à la saisie,
  blocage facultatif), longueur du résumé et modèle de message ; **branches masquées** du graphe
  et de la barre latérale (`dependabot/*`…), portée du graphe à l’ouverture.
- **Assistant** (fonctions IA activées) : un fil de discussion avec **GitHub Copilot CLI** ou
  **Claude Code** sur le poste, dans un worktree créé pour lui ; outils, plan, diffs et
  autorisations dans le panneau, skills jointes, historique local par dépôt et session reprise.
- **Assistants IA** (paramètres du dépôt) : instructions, skills, prompts et agents lus par
  Claude, GitHub Copilot, Codex, Cursor, Gemini ou Windsurf (`AGENTS.md`, `CLAUDE.md`,
  `.github/copilot-instructions.md`, `.claude/skills/`…), édités sans commit, créés depuis des
  modèles ; « source unique » : `CLAUDE.md` importe `AGENTS.md`.
- **Sources partagées** (Paramètres) : un dépôt Git (dernier tag `vX.Y.Z` ou tête d’une branche)
  ou un dossier, même sur un partage réseau, qui fournit hooks et skills à l’équipe ; copie
  locale vérifiée au démarrage puis régulièrement, journal des changements, mise à jour
  automatique ou proposée, retour à la version précédente ; ses hooks peuvent servir de hooks
  globaux, ses skills sont déployées dans `~/.claude/skills`, `~/.copilot/skills` ou
  `~/.agents/skills` (Réglages › Skills › Globales). Dans un
  dépôt (page « Assistants IA ») : skills, hooks et instructions déployés en local (exclus de Git)
  ou partagés (commités), blocs gérés dans `AGENTS.md` / `CLAUDE.md` ; mises à jour proposées
  dans un bandeau, jamais appliquées sans accord, conflits avec diff.
- **Thèmes** : Gitsune, Darcula, One Dark, Nord, Solarized, GitHub, IntelliJ… ; couleur d’accent,
  densité, police du code ; mise en page adaptée aux grands écrans comme aux fenêtres étroites ;
  animations (désactivables).
- **Liens `gitsune://`** pour les autres applications de la suite (Baku) : ouvrir un dépôt,
  l’historique d’un fichier, un commit, le blame d’une ligne, une branche (avec confirmation)
  ou préremplir le message de commit (jamais commité d’office).
- **Palette de commandes** (Ctrl+K) : actions, branches, dépôts récents, onglets.
- **Aide intégrée** (F1) : guide par sujets avec recherche, raccourcis clavier, notes de
  version affichées après chaque mise à jour.

## Développer

Prérequis : Node.js 22 ou plus récent, Rust stable ; sous Linux, les dépendances de Tauri
(`libwebkit2gtk-4.1-dev librsvg2-dev libdbus-1-dev`) ; sous Windows, les outils de
compilation C++ de Visual Studio et [Strawberry Perl](https://strawberryperl.com/) (OpenSSL,
compilé avec l'application pour les clés SSH ed25519 : le Perl de Git pour Windows ne
convient pas, `OPENSSL_SRC_PERL` peut désigner le bon).

Le code partagé de la suite (connecteurs GitHub et Jira, client HTTP) vient du kit du
Bestiaire, sous-module `vendor/bestiaire` : `git clone --recurse-submodules`, ou
`git submodule update --init` après un clone. Le dépôt du kit est public : ni le clone ni la
CI n'ont besoin de jeton.

```sh
npm install
npm run dev        # interface seule dans le navigateur, avec des dépôts de démonstration
npm run app        # application de bureau (moteur Rust réel)
npm run app:build  # installateurs (Git embarqué pour LFS téléchargé au besoin)
```

Vérifications :

```sh
npm run format:check && npm run lint && npm run typecheck && npm test
cargo fmt --all --check && cargo clippy --workspace --all-targets -- -D warnings && cargo test --workspace
```

### Publier une version soi-même (site du Bestiaire)

Sans compilation sur GitHub Actions (ni minutes consommées) : `npm run publication` compile
les installateurs sur ce poste et prépare le dossier attendu par le site du Bestiaire
(`public/telechargements/gitsune/`) ; `--release` les publie aussi sur GitHub.

```sh
npm run publication                                  # version de package.json
npm run publication -- --version 0.5.0-beta.1        # préversion (package.json remis en l'état)
npm run publication -- --release                     # + release GitHub, puis le site se republie
npm run publication -- --sortie ../bestiaire/public/telechargements/gitsune
npm run publication -- --notes-seules
```

- **Résultat** : `publication/<version>/notes.md` et les installateurs (`*-setup.exe`,
  `*.msi`, `*.dmg`, `*.AppImage`, `*.deb`, `*.rpm`), plus `publication/historique.json`, les
  notes de toutes les versions publiées au format du site (complété à chaque publication,
  versions de `CHANGELOG.md` comprises).
- **Notes** : section de la version dans `CHANGELOG.md` s'il existe, sinon commits
  (Conventional Commits) depuis le tag précédent, rangés comme le changelog des autres
  applications (✨ Nouveautés, 🐛 Corrections…).
- **Version** : `--version` est écrite le temps de la compilation dans `package.json` et
  `Cargo.toml` (version affichée par l'interface et vue par la mise à jour intégrée), puis
  ces fichiers sont remis en l'état, même après une erreur ou un Ctrl+C.
- **Signatures des mises à jour** : avec `TAURI_SIGNING_PRIVATE_KEY` (contenu de la clé) ou
  `TAURI_SIGNING_PRIVATE_KEY_PATH` (son chemin), et `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`,
  chaque installateur reçoit son `.sig`, publié à côté (dossier du site et release). Une release
  publiée ainsi n'a pas de `latest.json` : elle n'est pas proposée en mise à jour automatique.
- **Systèmes** : chaque poste ne produit que ses installateurs ; compiler sur chaque système
  puis réunir les dossiers (un dossier existant est complété). Une préversion non numérique
  (`-beta.1`) n'a pas d'installateur MSI : WiX la refuse, seul l'installateur NSIS est produit.
- **`--release`** (GitHub CLI `gh` connecté, commit déjà poussé) : release créée avec les
  installateurs et les notes (préversion si la version en est une), ou installateurs ajoutés
  à une release existante ; le site du Bestiaire est prévenu et se republie (`--sans-site`
  pour s'en passer). Le workflow de release construit les installateurs Windows, macOS (Apple Silicon) et Linux (x64, ARM64) de chaque nouvelle release ; une exécution manuelle (Actions › Release › Run workflow : plateformes cochées, tag de la release à compléter) reconstruit celles qui ont échoué. Il ne recompile pas une release qui a déjà ses installateurs ; la variable de dépôt `PUBLICATION_LOCALE` à `true` (Settings → Secrets and variables → Actions → Variables) supprime toute compilation automatique, les exécutions manuelles restant possibles.
- `--sans-compilation` reprend les installateurs déjà compilés ; réglages propres à
  l'application dans la section `publication` de `package.json` ;
  `npm run publication -- -h` pour tout le détail. Script commun aux applications de la
  suite (repris de Datanuki).

## Architecture

Voir [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md). En bref : une interface React (zustand,
listes virtualisées, motion) parle à un moteur Rust par des commandes Tauri ; le moteur embarque
libgit2 (aucune installation de Git requise) et range les secrets dans le trousseau du système.

## Licence

[GNU GPL v3.0](LICENSE) (`GPL-3.0-only`), © 2026 MrBiggleux. Gitsune peut être utilisé, étudié,
modifié et redistribué ; une version modifiée qui est distribuée doit l'être sous la même
licence, avec son code source. Les versions jusqu'à la 0.9.0 ont été publiées sous licence MIT.
