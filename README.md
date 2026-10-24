<p align="center">
  <img src="public/gitsune.svg" width="112" alt="Gitsune" />
</p>

<h1 align="center">Gitsune</h1>

<p align="center">
  Client Git de bureau élégant et rapide — la clarté visuelle de GitKraken, l’efficacité de Fork.<br />
  Windows · macOS · Linux — rien d’autre à installer.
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
- **Paramètres du dépôt** (dans son `.git/config`) : branche principale et **branches
  protégées** (cadenas, confirmation avant suppression ou poussée forcée) ; stratégie de pull
  (fusion, rebase, avance rapide seulement), élagage et récupération automatique propres au
  dépôt ; **signature des commits** OpenPGP, SSH ou X.509 (clés trouvées, test de signature ;
  commits, amend, fusions, cherry-pick et revert signés, badge « Signé ») ; langues du
  correcteur, convention **Conventional Commits** (types, portées, « ! », aide à la saisie,
  blocage facultatif), longueur du résumé et modèle de message ; **branches masquées** du graphe
  et de la barre latérale (`dependabot/*`…), portée du graphe à l’ouverture.
- **Assistants IA** (paramètres du dépôt) : instructions, skills, prompts et agents lus par
  Claude, GitHub Copilot, Codex, Cursor, Gemini ou Windsurf (`AGENTS.md`, `CLAUDE.md`,
  `.github/copilot-instructions.md`, `.claude/skills/`…), édités sans commit, créés depuis des
  modèles ; « source unique » : `CLAUDE.md` importe `AGENTS.md`.
- **Sources partagées** (Paramètres) : un dépôt Git (dernier tag `vX.Y.Z` ou tête d’une branche)
  ou un dossier, même sur un partage réseau, qui fournit hooks et skills à l’équipe ; copie
  locale vérifiée au démarrage puis régulièrement, journal des changements, mise à jour
  automatique ou proposée, retour à la version précédente ; ses hooks peuvent servir de hooks
  globaux, ses skills sont déployées dans `~/.claude/skills` et `~/.copilot/skills`. Dans un
  dépôt (page « Assistants IA ») : skills, hooks et instructions déployés en local (exclus de Git)
  ou partagés (commités), blocs gérés dans `AGENTS.md` / `CLAUDE.md` ; mises à jour proposées
  dans un bandeau, jamais appliquées sans accord, conflits avec diff.
- **Thèmes** : Gitsune, Darcula, One Dark, Nord, Solarized, GitHub, IntelliJ… ; couleur d’accent,
  densité, police du code ; mise en page adaptée aux grands écrans comme aux fenêtres étroites ;
  animations (désactivables).
- **Palette de commandes** (Ctrl+K) : actions, branches, dépôts récents, onglets.
- **Aide intégrée** (F1) : guide par sujets avec recherche, raccourcis clavier, notes de
  version affichées après chaque mise à jour.

## Développer

Prérequis : Node.js 22, Rust stable ; sous Linux, les dépendances de Tauri
(`libwebkit2gtk-4.1-dev librsvg2-dev libdbus-1-dev`) ; sous Windows, les outils de
compilation C++ de Visual Studio et [Strawberry Perl](https://strawberryperl.com/) (OpenSSL,
compilé avec l'application pour les clés SSH ed25519 : le Perl de Git pour Windows ne
convient pas, `OPENSSL_SRC_PERL` peut désigner le bon).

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

## Architecture

Voir [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md). En bref : une interface React (zustand,
listes virtualisées, motion) parle à un moteur Rust par des commandes Tauri ; le moteur embarque
libgit2 (aucune installation de Git requise) et range les secrets dans le trousseau du système.

## Licence

MIT
