# Gitsune — notes pour les agents

Client Git de bureau : Tauri 2 + React 19 / TypeScript (Vite) + moteur Rust (libgit2 embarqué via
`git2`). Windows, macOS et Linux. Voir docs/ARCHITECTURE.md.

- Moteur : `crates/gitsune-core` (sans Tauri, testable seul). Commandes Tauri, comptes, trousseau,
  hébergeurs (GitHub, Azure DevOps, GitLab) : `src-tauri/src/`. Transferts (clonage, fetch,
  pull) aussi par le Git externe sur demande (`external.rs`, réglage « Moteur Git »,
  identifiants par Gitsune en `GIT_ASKPASS`, reconnu à `GITSUNE_ASKPASS`) ; tout le reste par libgit2.
- Kit du Bestiaire : sous-module `vendor/bestiaire` (`git submodule update --init` après un
  clone ; `vendor/bestiaire/docs/KIT.md`). GitHub (PR, revue, issues, projets, « mes PR »,
  connexion par code) et Jira passent par `bestiaire-connectors` (`github`, `jira`) et
  `bestiaire-net` (client HTTP) : `src-tauri/src/providers/github*.rs`, `jira.rs`,
  `github_login.rs` ne sont que des enveloppes, `kit.rs` convertit erreurs et types. Un défaut
  du code partagé se corrige dans le dépôt `bestiaire`, puis on monte le sous-module
  (`build(kit): …`) ; jamais de modification dans `vendor/`. Le sous-module ne pointe que sur
  un commit de `main` du kit : les PR de `bestiaire` sont fusionnées en « squash » et leur
  branche supprimée, un commit de branche devient injoignable (« object not found » à la mise
  à jour du sous-module). Ordre : fusionner la PR du kit, remonter le sous-module sur le
  commit de `main` obtenu, puis la PR de Gitsune. Cargo : dépendances `path`,
  `exclude = ["vendor"]` ; TypeScript : alias `@bestiaire/*` (types seulement dans les
  moteurs `tauri.ts` / `demo.ts`). CI : `submodules: true`, sans jeton (`bestiaire` est
  public). Docs : section « Kit du
  Bestiaire » de docs/ARCHITECTURE.md.
- Aides IA (désactivées par défaut) : couche `bestiaire-ai` du kit (fournisseurs, flux
  annulables, Copilot CLI, clés `ai:<fournisseur>` au trousseau) par le service `Ai`
  (`kit::ai`, `AppState.ai`) ; `src-tauri/src/ai.rs` ne garde que les consignes de Gitsune,
  les commandes `ai_*` / `copilot_*` de `commands.rs` ne font que transmettre, `kit::ai_error`
  convertit les erreurs (tout code du kit doit avoir sa traduction, vérifié par un test).
  Catalogue des modèles et lecture des réponses : `@bestiaire/ai`, relu par `src/lib/assist.ts`
  (prix par `formatPrice`, jamais de modèle recopié dans Gitsune).
  Assistant (agents de code locaux, Copilot CLI et Claude Code) : couche `bestiaire-agents` du
  kit, `src-tauri/src/assistant.rs` (fils, worktree, historique JSONL local, événement
  `gitsune://assistant`), panneau `AssistantPanel` (lazy), `store/assistant.ts`.
- Interface : `src/` (zustand, @tanstack/react-virtual, motion, lucide-react). Le contrat interface ↔
  moteur est `src/lib/backend/index.ts` + `src/lib/types.ts` ; garder `tauri.ts`, `demo.ts` et les
  commandes Rust (`src-tauri/src/commands.rs`) alignés. Les types Rust sont sérialisés en camelCase
  (énumérations en kebab-case).
- `npm run dev` fait tourner l'interface dans un navigateur avec le moteur de démo (`demo.ts`,
  dépôts simulés) : pratique pour développer et faire des captures.
- Opérations qui modifient un dépôt : passer par `src/lib/actions.ts` (notification + rechargement).
- Vérifications : `npm run format:check && npm run lint && npm run typecheck && npm test` et
  `cargo fmt --all --check && cargo clippy --workspace --all-targets -- -D warnings && cargo test --workspace`
  (sous Linux, `src-tauri` exige `dist/` : `mkdir -p dist && touch dist/index.html`).
  `npm run build` vérifie aussi le découpage (`scripts/check-bundle.mjs`) : les moteurs
  `tauri.ts` / `demo.ts`, chargés par `await import`, ne doivent dépendre que de types et de
  modules exclus du morceau « app » (vite.config.ts), sinon page blanche au démarrage.
- Secrets : jetons et phrases de passe uniquement dans le trousseau du système (crate `keyring`),
  jamais dans un fichier ni envoyés à l'interface.
- Thèmes : palettes en variables CSS (`src/styles/themes.css`, liste dans `src/lib/themes.ts`) ;
  jamais de couleur en dur dans les composants. Couleurs des branches : `--lane-0` à `--lane-9`.
- Listes déroulantes : toujours `Select` (choix dans une liste) ou `Combobox` (texte libre +
  suggestions) de `src/components/Select.tsx`, jamais de `<select>` / `<datalist>` natifs
  (liste dessinée par le système, hors thème ; interdits par ESLint).
- Aide intégrée (F1, reprise de Makeneko et Loginu) : contenu en données par langue
  (`src/help/fr.ts`, `en.ts`, `sr.ts`, mêmes sujets et mêmes blocs ; `{key:palette}` pour un
  raccourci nommé de `src/lib/shortcuts.ts` (`SHORTCUTS`), jamais « Ctrl+… » en dur). Notes de
  version lues dans `CHANGELOG.md` (tenu par release-please : ne pas le modifier à la main) et
  affichées après une mise à jour (`store/onboarding.ts`) ; traduites dans
  `src/help/changelog/en.md` et `sr.md` (mêmes versions, sections et éléments, vérifié par
  `releaseNotes.test.ts`) : à compléter à chaque version, sinon elle s'affiche en français. Commit
  de ces traductions en `chore(aide): …` (type masqué du changelog) : en `docs`, il s'ajouterait
  lui-même à la version et ferait échouer le test. Tout `feat`, `fix`, `perf`, `refactor`, `docs` ou
  `build` fusionné avant la PR de version y ajoute un élément : compléter la traduction juste
  avant de la fusionner. Nouvelle fonction visible : mettre
  à jour le sujet d'aide concerné.
- Textes de l'interface, commentaires et docs en français. Quelques « astuce React : … » en
  commentaire sont bienvenus (l'auteur apprend React).
- Titres de PR / commits en Conventional Commits.
- CI (dépôt public : minutes des runners standard non comptées ; une PR venue d'un fork attend
  l'approbation de l'auteur) : **aucune CI sur les PR ni les commits**, seulement les
  releases (`release.yml` : release-please sur `main` ; installateurs Windows, macOS et Linux
  sur un tag ; Actions › Release › Run workflow, avec le tag, pour reconstruire une plateforme
  qui a échoué). Tout
  vérifier en local avant de pousser, regrouper les commits en un seul push, relire le titre
  de la PR (Conventional Commits, il devient le commit de squash). Fusionner en « Squash and
  merge » : avec un commit de fusion, release-please compte la PR deux fois (le commit et la fusion). `ci.yml`, `ci-macos.yml`
  et `pr-title.yml` restent lançables à la main (Actions › Run workflow) ; pour les remettre
  sur les PR, rétablir leurs déclencheurs (indiqués en tête de chaque fichier). Ne jamais
  pousser un commit vide ni relancer un job pour rien. Actions épinglées par SHA
  (`@<sha> # vX.Y.Z`, Dependabot les monte).
- Dépôt public, l'auteur seul y contribue : rien de privé dans un fichier, un message de commit
  ni un journal Actions (secret, adresse interne, donnée personnelle) ; les journaux sont publics
  et les variables Actions n'y sont pas masquées (une valeur sensible va dans un secret).
- Installateurs : Windows, Linux et macOS Apple Silicon seulement ; jamais d'installateur macOS
  Intel (x86_64) ni universel (Apple abandonne les Mac Intel après macOS 26).

## Performances (à prendre en compte dans chaque développement)

Cible : rester fluide sur un dépôt de 50 000 commits, des centaines de branches et des milliers
de fichiers modifiés. Mesurer avant et après tout changement sur un chemin chaud :
`cargo run --release -p gitsune-core --example perf -- <dépôt>` (moteur), `--example clone_perf
-- <url>` pour un clonage phase par phase (dépôt servi en local par `git daemon`, à comparer
avec `git clone`), et un profil Chromium du mode démo (tâches longues, images du défilement)
pour l'interface.

- Moteur : jamais de parcours complet de l'historique ni d'appel coûteux par branche ou par
  fichier dans une boucle ; réutiliser les caches (`history.rs` : ordre de l'historique,
  avance/retard) et lire la configuration une seule fois. Travail lourd hors du fil de
  l'interface (`spawn_blocking`), parallélisé si utile.
- Réseau : aucune requête par ligne ou par commit ; regrouper (lots, GraphQL avec alias),
  différer (debounce), mettre en cache, et ne jamais bloquer l'affichage sur l'hébergeur.
- Interface : listes longues virtualisées (`@tanstack/react-virtual`) ; lignes en `memo` avec
  des props stables (pas de fonction ou d'objet recréé à chaque rendu) ; sélecteurs zustand
  étroits (un champ, pas tout le store) ; calculs dérivés en `useMemo` ; ne pas réécrire le
  store quand les données n'ont pas changé.
- Rechargements : ne relire que ce qui a pu changer (statut seul après une écriture de fichier,
  historique seulement si références, HEAD ou remises ont bougé) ; tâches de fond espacées et
  sérialisées.
- Vues lourdes et rarement ouvertes (statistiques, conflits, issues, correcteur, coloration) :
  chargées à la demande (`React.lazy`).
- Publication locale (sans compilation sur Actions) pour le site du Bestiaire : `npm run
publication` (`scripts/publication.mjs`, logique testée dans `scripts/lib/publication.mjs`) →
  `publication/historique.json` + `publication/<version>/notes.md` + installateurs ; `--release`
  publie la release GitHub et prévient le site. Workflow de release : job `verifier` (release déjà
  pourvue, variable `PUBLICATION_LOCALE`). Script commun aux applications de la suite (identique octet pour octet)
  (réglages propres : `publication` de package.json) : le corriger dans toutes.
