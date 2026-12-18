# Architecture de Gitsune

```
┌─────────────────────────── Interface (src/) ───────────────────────────┐
│ App ─ TabStrip (onglets, groupes)                                      │
│     ├ Home (récents, stats, activité)                                  │
│     ├ RepoView ─ Toolbar · Sidebar · CommitGraph / DiffView /          │
│     │            ConflictView / PullRequests · DetailsPanel            │
│     └ Dialogs (clone, comptes, réglages, flow, LFS…) · CommandPalette  │
│ store/ (zustand) : tabs, recent, repos, accounts, settings, ui, toasts │
│ lib/actions.ts : opérations Git + notifications + rechargement         │
│ lib/backend : contrat `Backend` ─┬─ tauri.ts (moteur Rust)             │
│                                  └─ demo.ts  (dépôts simulés)          │
└──────────────────────────────────┬─────────────────────────────────────┘
                     invoke / évènements (gitsune://progress, repo-changed)
┌──────────────────────────────────┴─────────────────────────────────────┐
│ src-tauri : commandes, surveillance des dossiers, comptes (JSON) et     │
│ secrets (trousseau du système), hébergeurs (GitHub, Azure, GitLab)      │
│ crates/gitsune-core : Git via libgit2 (git2, embarqué) — log, diff,     │
│ index, branches, fusion, rebase, conflits, stash, remotes, Flow, LFS    │
└─────────────────────────────────────────────────────────────────────────┘
```

## Interface

- **Un module par responsabilité** : les stores zustand gardent l'état (onglets persistés, dépôts
  chargés en mémoire), les composants l'affichent. Les opérations qui modifient un dépôt passent
  par `lib/actions.ts`, qui affiche le résultat et recharge le dépôt. Une seule à la fois par
  dépôt (`store/operations.ts`, `exclusive`) : une autre demandée entre-temps est refusée avec un
  message, le fetch automatique (tâche de fond) est attendu puis cède ; pendant l'opération, les
  rechargements de la surveillance sont ignorés (fichiers à moitié écrits) et la barre d'outils
  montre le bouton occupé.
- **Graphe** (`lib/graph.ts`, testé) : disposition en voies calculée côté interface à partir des
  parents des commits (ordre topologique fourni par le moteur). Les voies ne glissent pas : les
  traits restent droits et une voie libérée est réutilisée. Le rendu (`GraphCell`) dessine chaque
  ligne en SVG ; la liste est virtualisée (`@tanstack/react-virtual`) et chargée par pages.
- **Conflits** (`lib/conflict.ts`, testé) : découpage des marqueurs (diff3 compris) et
  reconstruction du fichier selon les choix ; le moteur fournit aussi les versions base / nôtre /
  leur de l'index.
- **Mise en page adaptative** : trois colonnes sur grand écran ; sous 1080 px, les branches passent
  en panneau superposé ; sous 820 px, les détails aussi. Barre d'outils et graphe s'adaptent par
  requêtes de conteneur CSS.
- **Registre des dépôts** (`gitsune-core::registry`, `store/registry.ts`) :
  `<config>/repositories.json` garde récents, noms d'onglet, étiquettes et espaces de travail
  (écriture atomique, différée d'une seconde ; lisible par d'autres programmes). Les stores
  restent en mémoire et dans le stockage de la fenêtre (affichage immédiat) ; au lancement, la
  copie la plus récente l'emporte (`updatedAt`). Chaque dépôt a un identifiant, recopié avec son
  nom et ses étiquettes dans `.git/gitsune/repo.json` : un dépôt déplacé est reconnu à
  l'ouverture ou au parcours d'un espace de travail, et un registre perdu se reconstruit.
- **Transfert des réglages** (Réglages › Transfert ; `lib/settingsTransfer.ts` : format et
  fonctions pures, `lib/settingsTransferIO.ts` : collecte et application ;
  `gitsune-core::transfer`) : un fichier JSON versionné (`format: "gitsune-settings"`) en
  cinq parties au choix — préférences (store `settings`, disposition), comptes (sans secret) et
  comptes par dépôt, espace de travail (registre, onglets et groupes, portée du graphe,
  remotes et branche de chaque dépôt connu), paramètres des dépôts (niveau `.git/config`,
  règles communes et des espaces), hooks globaux (scripts) et sources partagées. Les dépôts
  sont lus en un appel (`repo_snapshots`, en parallèle, sans parcours de l'historique). À
  l'import, les chemins sont réécrits d'après des correspondances de dossiers (le plus long
  préfixe ; dossier personnel et espaces proposés, séparateurs du système), les programmes
  d'un autre système laissés de côté, comptes reconnus par hôte et identifiant, récents,
  étiquettes et espaces réunis ; les dépôts absents se reclonent (`cloneMissing`) et
  retrouvent leurs paramètres et leurs onglets.
- **Serveur MCP** (`gitsune --mcp`, `gitsune-core::mcp`, intercepté dans `main` avant l'instance
  unique) : JSON-RPC 2.0 sur stdio, sans dépendance ; outils en lecture seule
  (`list_repositories`, `list_labels`, `repository_status`, `list_branches`, `recent_commits`)
  sur les seuls dépôts connus (registre et espaces de travail, parcourus au plus toutes les
  30 s). Désactivé par défaut : `<config>/mcp.json`, écrit par l'interface (`store/mcp.ts` :
  réglage `mcpServer` et fonctions IA activées), lu au lancement ; refus sinon.
  **Outils d'écriture** (`create_branch`, `checkout`, `commit`, `stash`, `fetch`, `pull`,
  `push`, `open_repository`), sur un second réglage (`mcpWriteTools`, `writeTools` dans
  `mcp.json`, coupé par défaut) : le serveur vérifie les arguments et résout le dépôt, puis
  passe la demande à l'application ouverte par le pont `gitsune-core::mcp_bridge` — écoute
  sur 127.0.0.1 (`src-tauri/src/mcp_bridge.rs`), point de rendez-vous
  `<config>/mcp-bridge.json` (port, clé de 256 bits, processus ; 0600 sous Unix) publié
  seulement quand les outils d'écriture sont activés et retiré à la fermeture ; une demande
  et une réponse JSON par connexion, clé comparée en temps constant. L'interface reçoit
  `gitsune://mcp-request`, la fait confirmer (`McpRequestDialog`, file
  `store/mcpRequests.ts`, exécutions sérialisées ; `open_repository` sans confirmation),
  l'exécute par `actions.ts` (`lib/mcpRequests.ts` : dépôt ouvert dans un onglet, résultat
  vérifié sur l'état relu) et répond par `mcp_reply` avec les notifications du dépôt pendant
  l'opération. Sans réponse dans les 14 minutes, la demande est refusée.
- **Agents cloud** (vue « Agents », `AgentsView.tsx`, chargée à la demande) : tâches de l'agent
  cloud de Copilot par l'API REST « agent tasks » de GitHub (`providers/github_agents.rs`,
  préversion `2026-03-10` ; refus 401/403/404 traduits en `AgentTasksDenied`), relues toutes
  les 30 s tant qu'une tâche avance ; sessions Claude Code retrouvées dans les commits récents
  (`gitsune-core::agent_sessions`, ligne `Claude-Session:`, parcours borné à 3 000 commits) ;
  démarrage d'une session Claude par `claude --cloud` dans un terminal (`claude_cli.rs`), la
  tâche passée par un fichier temporaire, jamais interprétée par le shell.
- **Sécurité** (vue « Sécurité », `SecurityView.tsx`, chargée à la demande ; `store/security.ts`,
  `lib/security.ts`) : alertes GitHub Advanced Security en lecture par `bestiaire_connectors::github`
  (`providers/github_security.rs` : code scanning d'une référence, `refs/heads/<branche>`,
  `refs/pull/<n>/merge` ou la branche par défaut, et détail d'une alerte avec l'aide de la
  règle ; Dependabot ; secret scanning, jamais la valeur d'un secret), pages de 100 plafonnées
  à 2 000 alertes, rien de lu avant l'ouverture de la vue, listes gardées 5 minutes par
  référence. Fichiers SARIF lus par `bestiaire-analysis` (`src-tauri/src/sarif.rs` : `.sarif`
  ou `.json`, 100 Mo au plus, seul le rapport à plat est renvoyé) ; chemins absolus d'un SARIF
  produit en CI ramenés au dépôt (`repoRelative`). Un modèle commun (`Problem`) sert aux deux
  sources : liste virtualisée par sévérité, règle ou fichier, détail avec chemin des données et
  ouverture du fichier à la ligne (blame). Portée `security_events` ajoutée au jeton GitHub.
  Comparaison avec la branche par défaut, par numéro d'alerte (`compareAlerts`) : introduites
  (ouvertes sur la branche, pas sur la branche par défaut) et corrigées (état `fixed` sur la
  branche, encore ouvertes sur la branche par défaut), deux listes de plus gardées en cache.
  Dependency review de la cible de la PR (sinon la branche principale) à la branche. SARIF
  d'un artefact de GitHub Actions : artefacts récents du dépôt filtrés par branche (une liste,
  300 au plus), archive lue sous 200 Mo (`tooLarge` du kit → `downloadTooLarge`), fichiers
  `.sarif` / `.sarif.json` extraits par un lecteur zip minimal (`sarif.rs`, `flate2`) et réunis
  en un rapport. Marqueurs dans les diffs (`useSecurityMarks`, `SecurityMark`) : seulement les
  alertes et le rapport déjà en mémoire, aucune requête ; un clic choisit le problème dans le
  store (`focus`) et ouvre la vue.
- **README** (`crates/gitsune-core/src/readme.rs`, `components/repo/ReadmeView.tsx` chargée à
  la demande, `lib/markdown.ts` en mode `document`, `lib/readmeCommands.ts`,
  `lib/readmeLinks.ts`) : README trouvé dans l'ordre de GitHub (`.github`, racine, `docs`),
  coupé à 1 Mo ; Markdown cités et images du dépôt lus par chemin vérifié (`safe_path`), les
  images en `data:` (5 Mo au plus) ; images web en `https:` seulement, sans référent. Le HTML
  courant des README est ramené au Markdown (rien d'injecté). Blocs de commandes : shell
  d'après le langage, invites et sorties de session retirées, valeurs à compléter signalées ;
  exécution par `run_readme_command` : dialogue natif avec le texte exact à chaque fois, puis
  `terminal::run_in` à la racine du dépôt. Affiché à l'ouverture d'un dépôt dans un nouvel
  onglet (`openRepoPath`, réglage `readmeOnOpen` ; pas pour les onglets restaurés ni quand une
  autre vue est demandée), par la palette ou le menu d'un onglet.
- **État des hébergeurs** (`providers/host_status.rs`, `store/hostStatus.ts`,
  `components/repo/HostStatus.tsx`) : pages de statut publiques (GitHub, Bitbucket, Azure
  DevOps, GitLab.com) lues par `bestiaire_connectors::status`, sans compte ni jeton, une fois
  toutes les 5 minutes au plus par hébergeur, partagées par les onglets, seulement quand un
  dépôt de cet hébergeur est affiché et la fenêtre visible. Pastille sur le bouton de
  l'hébergeur, détail (incidents, services touchés) sous sa flèche ; un échec réseau (fetch,
  pull, push) cite l'incident d'après le dernier état lu, sans requête de plus.
- **Terminaux et commandes** (`terminal.rs`, `scripts.rs`, `programs.rs` ; interface :
  `lib/run.ts`, `store/run.ts`, `components/repo/runMenus.tsx`) : profils détectés une fois
  (PATH, Git for Windows, `vswhere` pour les Developer PowerShell / invites de Visual Studio,
  iTerm, terminaux Linux) et ouverts dans le dépôt ; scripts des `package.json` et fichiers de
  script (`.ps1`, `.cmd`/`.bat`, `.sh`, `.mjs`/`.cjs`/`.js`, `.py`) relus par le moteur, à la
  racine ou aussi dans les sous-dossiers (option du dépôt : parcours `ignore` borné en
  profondeur et en entrées, sans `node_modules`, dossiers cachés ni dépôts imbriqués) ;
  l'interface ne donne qu'un dossier et un nom, ou un chemin, vérifiés (dans le dépôt, sans
  `..` ni lien sortant). Scripts lancés avec le gestionnaire du projet, fichiers par leur
  interpréteur, dans leur dossier ; autorisés une fois par dépôt, dossier, nom et commande, ou
  par chemin et empreinte SHA-256 du fichier (confirmation native qui en montre le début, à
  nouveau s'ils changent) ;
  commandes personnalisées gardées dans `<config>/programs.json`, chaque script nouveau ou
  modifié confirmé nativement. Un script s'exécute dans un terminal visible qui reste ouvert :
  `-NoExit -Command` (PowerShell, jamais de script encodé ni de stratégie contournée), fichier
  `.cmd` ou `sh` temporaire (0700) qui s'efface lui-même.
- **Thèmes** : variables CSS par palette (`data-palette`) et famille (`data-kind`) sur `<html>`.
  Thèmes à contraste élevé (`high-contrast-*`, texte à 7:1 au moins, vérifié par
  `lib/themes.test.ts`) : accent imposé, focus tracé partout, pris d'office quand le système
  demande un contraste élevé (`prefers-contrast: more`, réglage `systemContrast`). Couleurs
  forcées (thèmes de contraste de Windows, `forced-colors: active`) : `data-forced` sur `<html>`,
  `forced-color-adjust: none` et surfaces, texte, sélection en couleurs système (`Canvas`,
  `CanvasText`, `Highlight`, `Mark`…), le reste venant du thème à contraste élevé de la famille.
- **Affichage allégé** (`lib/renderMode.ts`, réglage `liteMode` : automatique, activé,
  désactivé) : sans carte graphique, WebView2 dessine tout sur le processeur (et, en Bureau à
  distance, chaque image traverse le réseau). En automatique, il s'active quand le moteur WebGL
  est logiciel (SwiftShader, « Microsoft Basic Render Driver », llvmpipe, ou pas de WebGL) ou
  quand la session Windows est distante (commande `display_info`,
  `GetSystemMetrics(SM_REMOTESESSION)`, relue au retour du focus). Il pose `data-lite` sur
  `<html>` (aucun `backdrop-filter`, ombres réduites à un filet par `--shadow` dans
  `themes.css`), coupe les animations CSS (`data-motion="off"`, sauf les indicateurs
  d'activité) et celles de motion (`MotionConfig reducedMotion="always"`). Le flou derrière une
  fenêtre de dialogue est le plus coûteux : sans lui, une frappe rapide dans la palette passe
  de 236 à 37 ms (p95, processeur ralenti 4×, sans GPU).
- **Champs de saisie** : l'état d'un champ qui filtre une grande vue (recherche du graphe,
  filtre des branches) vit dans un petit composant ; la vue reçoit la valeur par
  `startTransition` (rendu interruptible), jamais à chaque frappe en rendu urgent.
- **Rechargements** (`store/repos.ts`) : après un changement de fichier, l'historique n'est relu
  que si les références, HEAD, les remises ou la portée du graphe ont changé ; les données
  identiques gardent le même objet, pour que les composants ne se re-rendent pas. Les longues
  listes (graphe, fichiers modifiés) sont virtualisées ; celles qui défilent avec d'autres contenus
  (branches et tags de la barre latérale, espaces de travail, recherche rapide, issues, PR)
  sont montées par tranches de 150 lignes à l'approche du bas (`hooks/useChunks.ts`), lignes
  en `memo`, animations limitées aux 30 premières. Les rafraîchissements d'un dépôt sont
  en série : une rafale d'événements du watcher n'en lance qu'un de plus après celui en cours,
  avec les besoins réunis. Le watcher dit ce qui a changé (`RepoChange`, `lib/repoChange.ts`) :
  fichier ou index → l'état seul ; branches distantes, tags, remises → les références seules ;
  HEAD, branche locale, opération en cours → tout. Un changement déjà couvert par un
  rechargement commencé après lui (celui qui suit une opération de l'application) est ignoré,
  et ceux du watcher seul sont espacés d'au moins la durée du précédent (400 ms à 10 s). Les
  fichiers signalés font relire le diff affiché (`store/fileChanges.ts`), même si l'état ne
  change pas.
  À l'ouverture, l'onglet n'attend que la lecture légère du dépôt (`openRepo` sans comptes) ;
  le graphe s'affiche avant l'état de la copie de travail, dont sont déduits les nombres de
  fichiers modifiés.
- **Défilement infini** (`CommitGraph.tsx`, `lib/graph.ts`) : première page courte (300
  commits), puis des pages de 1 500 à l'approche du bas ; la disposition du graphe reprend là
  où elle s'était arrêtée quand l'historique n'a fait que s'allonger.
- **Comptes de lignes** : désactivés par défaut (réglage « Nombre de lignes modifiées ») ; le
  moteur ne les calcule alors ni pour le détail d'un commit ni pour l'état.

- **Aide intégrée** (`src/help/`, `components/help/`, chargée à la demande) : sujets en
  données par langue (texte avec `code`, **gras**, liens `[…](#sujet)` et raccourcis
  `{key:nom}` tirés de `lib/shortcuts.ts`), recherche sans accents. Ouverte par F1 (⌘⇧? sur
  macOS), le bouton « ? » de la barre d'onglets, la palette et Réglages › À propos.
- **Notes de version** : `CHANGELOG.md` (release-please) lu au build (`?raw`) et découpé par
  `lib/releaseNotes.ts`. Au démarrage (`store/onboarding.ts`, clé `gitsune.onboarding`), si
  la version installée est plus récente que `seenVersion` et que `releaseNotes` est vrai,
  l'aide s'ouvre sur les notes en mode « nouveautés » (`useHelp().whatsNew`). `seenVersion`
  n'est noté qu'à la fermeture : « Fermer » (ou Échap) les remontrera à la mise à jour
  suivante, « Fermer et ne plus montrer » passe aussi `releaseNotes` à faux (réactivable dans
  Réglages › À propos). Nouvelle installation : rien, la version est seulement notée ;
  installation d'avant les notes (autres clés `gitsune.*`) : traitée comme une mise à jour.
  Navigateur piloté (`navigator.webdriver`) : rien, sauf avec `?notes` dans l'adresse.

## Moteur

- **libgit2 embarqué** (`git2` avec `vendored-libgit2`) : aucune installation de Git n'est
  nécessaire pour lire et modifier les dépôts, ni pour cloner, récupérer et pousser (HTTPS et SSH).
- **Identifiants** : pour une opération réseau, le compte choisi pour le dépôt (sinon le premier
  compte de l'hôte) fournit le jeton HTTPS ; en SSH : agent, clé du compte (phrase de passe dans le
  trousseau), puis clés usuelles de `~/.ssh`. Les secrets ne quittent jamais le moteur. Un compte
  par remote (`remoteAccounts`) et par sous-module (`submoduleAccounts`, `store/accounts.ts`),
  reportés sur leurs URL par `AppCredentials::with_remotes` ; sans choix, un sous-module suit
  le remote du dépôt qui partage son hôte et son propriétaire (`submoduleAccountOf`), pas le
  compte d'`origin`, qui pouvait être celui d'une autre organisation.
- **Git externe pour les transferts** (`external.rs`, réglage « Moteur Git » : `GitEngine` dans
  `CloneOptions`, `FetchOptions`, `PullOptions`) : clonage et fetch (donc la partie fetch du
  pull) par le `git` du système ou la distribution embarquée, qui résout les deltas sur tous
  les cœurs et extrait les fichiers en parallèle là où libgit2 n'a qu'un fil (mesure sur
  git/git servi en local : 40 s contre 33 s, écart croissant avec le nombre de cœurs et sous
  Windows). Tout le reste reste à libgit2 sur le même dépôt. Identifiants : Gitsune se lance
  lui-même comme programme de saisie (`GIT_ASKPASS`, `SSH_ASKPASS` : Git et SSH lancent
  `gitsune <question>` sans autre argument, reconnu à `GITSUNE_ASKPASS` par `askpass_prompt`) et
  répond par une liaison locale éphémère (127.0.0.1, clé à usage unique dans
  `GITSUNE_ASKPASS`) : identifiant et jeton du compte pour l'adresse demandée, phrase de passe
  d'une clé ; clé SSH du compte par `GIT_SSH_COMMAND` ; assistants d'identification de Git
  écartés quand Gitsune connaît un compte. Aucun secret dans l'environnement, les arguments ni
  un fichier. Progression lue sur `--progress` (mêmes phases), erreurs traduites
  (`authFailed`, `network`, `notFound`, `destinationExists`, sinon `commandFailed` avec les
  dernières lignes). Sans Git disponible, le moteur embarqué sert (journal).
- **Git LFS** n'est pas géré par libgit2 : les installateurs embarquent une distribution Git
  portable (`npm run git:bundle`, dugite-native, avec git-lfs) utilisée uniquement pour LFS ; à
  défaut, le Git installé sur le système. libgit2 n'exécutant pas les filtres externes, un
  fichier couvert par `filter=lfs` est indexé via `git lfs clean` (`lfs::stage_lfs`) : l'index
  reçoit le pointeur, avec les informations du fichier réel pour qu'il ne paraisse pas modifié.
- **Liens de clonage** : protocoles `x-github-client:`, `github-windows:`, `github-mac:`,
  `git-client:`, `x-git:`, `git:` et `gitsune:` déclarés pour l'application
  (`tauri-plugin-deep-link`, instance unique) ; `src-tauri/src/links.rs` garde les liens reçus
  jusqu'à ce que l'interface les prenne, `src/lib/cloneLinks.ts` les analyse (et le texte du
  presse-papier à l'ouverture du dialogue de clone) en n'acceptant que https, http, ssh, git
  et la forme `utilisateur@hôte:chemin`.
- **Liens profonds `gitsune://`** (pour les autres applications de la suite, Baku d'abord) :
  `open?repo=`, `history?repo=&path=`, `commit?repo=&sha=`, `blame?repo=&path=&line=`,
  `branch?repo=&name=&create=1` et `commit-message?repo=&message=` (paramètres encodés, chemin
  absolu du dépôt). Même chemin que les liens de clonage (instance unique, `links.rs`, 16 Kio
  au plus pour `gitsune:`) ; `src/lib/gitsuneLinks.ts` les analyse et valide chaque paramètre
  (dépôt absolu sans `..`, fichier relatif au dépôt, SHA hexadécimal, ligne, nom de branche
  `check-ref-format`, message sans caractère de contrôle, tailles bornées ; testé),
  `src/lib/gitsuneLinkActions.ts` les exécute : le dépôt doit s'ouvrir (onglet), extraire une
  branche se confirme, la créer passe par le dialogue de création prérempli, et le message
  n'est que prérempli dans la zone de commit (`store/commitPrefill.ts`, remplacement d'un
  brouillon confirmé), jamais commité. Le protocole `gitsune:` reste associé même quand le
  réglage des liens de clonage est désactivé : Baku détecte Gitsune par lui. Sans dépôt :
  `workspace?path=` (montre et déplie un espace de travail sur l'accueil) et `command?id=`
  (liste fermée : `open-folder`, `clone`, `init`, `my-work`, qui n'ouvrent qu'un dialogue ou
  une vue), utilisés par la Jump List.
- **Jump List** (Windows, réglage « Jump List de la barre des tâches », actif par défaut) :
  `src/lib/jumpList.ts` construit la liste (dépôts épinglés et récents, espaces de travail,
  tâches ; testé) et la tient à jour (abonnement aux stores, écriture différée et seulement si
  elle change) ; `src-tauri/src/jumplist/` vérifie les liens, répartit les places (réglage de
  Windows, 10 par défaut) chacune à son tour entre les catégories (testé) et l'écrit par COM
  (`ICustomDestinationList`, `shell.rs`, crate `windows`). Chaque entrée lance
  `gitsune.exe "gitsune://…"` : même chemin que les liens profonds. Les entrées que
  l'utilisateur retire sont gardées dans `jump-list.json` (Windows refuserait la catégorie qui
  les contient) ; désactiver le réglage vide la liste et ce fichier. Le processus prend
  l'identifiant d'application des raccourcis des installateurs (`IDENTIFIER`, posé par NSIS et
  MSI) avant d'ouvrir sa fenêtre, pour que la liste suive l'icône quel que soit le lancement.
- **Menu du Dock** (macOS, même réglage, « Menu du Dock ») : mêmes entrées que la Jump List,
  15 places (`src-tauri/src/jumplist/dock.rs`). Menu `muda` (celui de Tauri) dont l'identifiant
  de chaque entrée est son lien : Tauri relaie le clic à `on_menu_event`, qui le remet à
  `links::push`. Tauri n'exposant pas le menu du Dock, `applicationDockMenu:` est ajoutée à la
  classe du délégué de tao (`class_addMethod`, au `setup`), puis le délégué est reposé pour
  qu'AppKit relise ses méthodes. Le menu n'existe que pendant que Gitsune tourne.
- **Connexion GitHub** (`src-tauri/src/github_login.rs`) : jeton personnel, ou connexion par
  code (OAuth device flow du kit, github.com seulement) avec l'application OAuth de Gitsune
  (identifiant client public `CLIENT_ID`, aucun secret ; tant qu'il manque, le bouton est
  masqué). Même déroulé que la connexion Microsoft : le jeton OAuth reste dans le moteur
  (`github_device_wait`) jusqu'à l'enregistrement du compte (`AccountInput.deviceFlow`), puis va
  au trousseau comme un jeton personnel. Portées demandées : `providers::github::SCOPES`.
- **Connexion Azure DevOps** (`src-tauri/src/accounts.rs`, `entra.rs`, `winauth.rs`) : jeton
  (PAT), Microsoft Entra ID pour dev.azure.com (flux « code d'appareil » ; jeton
  d'actualisation dans le trousseau, jetons d'accès en mémoire, renouvelés à la demande, et
  passés à Git comme mot de passe) ou compte Windows pour un Azure DevOps Server (WinHTTP avec
  l'identité de la session pour l'API, `Cred::default()` pour Git, aucun secret).
  `providers::azure::execute` choisit l'authentification et ramène la version d'API d'un
  serveur à 6.0.
- **Pull requests d'une organisation** (`src-tauri/src/providers/org.rs`) : organisations
  GitHub (GraphQL groupé, `github_org.rs` ; PR des dépôts retenus par `open_pull_requests` du
  kit, dépôts illisibles avec une erreur codée), groupes GitLab et projets Azure DevOps (une liste
  des PR ouvertes du groupe ou du projet, gardée une minute, sert aux comptes par dépôt et aux
  PR elles-mêmes).
- **Mises à jour** (`src-tauri/src/updater.rs`, `src/store/updates.ts`) : releases GitHub du
  dépôt (API publique, sans jeton), version la plus récente au-delà de celle installée dont
  `latest.json` **fournit un paquet pour ce système** (chaque système arrive à la fin de sa
  construction), notes tirées du `CHANGELOG.md` du tag ou de sa traduction
  (`src/help/changelog/<langue>.md`, versions sautées comprises). Puis `tauri-plugin-updater`,
  comme Datanuki (corriger les deux ensemble), en deux temps : paquet téléchargé (progression
  `gitsune://progress`), signature vérifiée (clé publique de `tauri.conf.json`) et gardé en
  mémoire pendant qu'on travaille ; installé sur place au redémarrage demandé (Windows, macOS,
  AppImage, deb et rpm avec le mot de passe administrateur), refusé tant qu'une opération tourne.
  Seuls les fichiers de la release annoncée sont acceptés ; l'interface ne donne qu'une version.
- **Relecture d'une PR de l'organisation** (`src/lib/reviewPr.ts`,
  `gitsune_core::hosted::find_clone`) : clone local retrouvé parmi les dépôts connus d'après
  leurs remotes, sinon clonage proposé puis vue de relecture.
- **Aides IA** (`src-tauri/src/ai.rs`, couche `bestiaire-ai` du kit) : désactivées par
  défaut. `ai.rs` ne garde que les consignes de Gitsune (message de commit, explications d'un
  commit et d'une branche, revue avant commit, revue de PR, conflits, fichiers d'assistant,
  hooks) ; les commandes `ai_*` et `copilot_*` de `commands.rs` transmettent au service
  `bestiaire_ai::Ai` (`AppState.ai`, construit par `kit::ai` avec le trousseau de Gitsune :
  clés sous `ai:<fournisseur>`, jamais envoyées à l'interface). Le kit fait le reste : Claude
  (API Messages), OpenAI (API Responses) et Gemini (`streamGenerateContent`) en HTTP direct,
  réponse en flux (SSE) relayée à l'interface par l'événement `gitsune://ai`, demandes
  annulables (`ai_cancel`), reprises sur 429 / 503 / 529 avant le flux, flux coupé signalé
  (`network`). GitHub Copilot passe par la CLI de l'utilisateur (`bestiaire_ai::copilot`,
  connectée par `copilot login` ou `gh`) en mode non interactif, sans aucun outil, dans un
  dossier de travail vide. Modèle local : tout serveur compatible avec l'API « Chat
  Completions » d'OpenAI (LM Studio, Ollama, Jan, llama.cpp), à l'adresse réglée dans
  l'interface (`aiLocalUrl`), sans clé ni proxy ; modèles listés par `GET /models`, contexte
  plus court (`Provider::input_budget`), réflexion `<think>` retirée par l'interface
  (`withoutThinking`). Point d'accès compatible OpenAI : même API, à l'adresse
  `aiCompatibleUrl`, avec la clé personnelle du trousseau (`ai:compatible`) et le proxy du
  système. Erreurs du kit converties par `kit::ai_error` (sujet : la marque, l'hôte de
  l'adresse ou le modèle). Catalogue des fournisseurs et des modèles côté interface :
  `@bestiaire/ai` (`knownModels`, `providerInfo`, `formatPrice` dans la langue de
  l'interface), relu par `src/lib/assist.ts`.
  Le contexte (diff indexé ou d'un commit, borné ; résumés récents) vient de
  `gitsune-core::assist` ; les consignes sont dans `ai.rs`.
  L'interrupteur « Fonctions IA » (`aiEnabled`) masque toute l'interface liée à l'IA
  (`useAiEnabled`).
- **Assistant** (`src-tauri/src/assistant.rs`, couche `bestiaire-agents` du kit ; panneau
  `AssistantPanel`, chargé à la demande, tout à droite de la vue d'un dépôt) : agents de code
  locaux, GitHub Copilot CLI par ACP (`copilot --acp --stdio`) et Claude Code par son flux
  JSON (`--input-format stream-json --permission-prompt-tool stdio`), lancés et pilotés par
  le kit, qui en fait des événements communs (`AgentEvent` : message, réflexion, outil, plan,
  autorisation, fin de tour, erreur codée). Un fil par conversation, dans un worktree créé
  pour lui (branche `assistant/<id>` depuis la HEAD, `<parent>/<dépôt>.worktrees/assistant-<id>`)
  ou dans le dépôt. Historique local par dépôt dans le dossier de données :
  `assistant/<empreinte du chemin>/threads.json` + `<fil>.jsonl` (entrées `ThreadEntry` de
  `@bestiaire/ai`, morceaux de texte réunis avant écriture) ; session de l'agent reprise au
  message suivant (`--resume`, `session/load`). Événements relayés par `gitsune://assistant`
  (`AssistantUpdate` : fil et entrée), lus par `store/assistant.ts` ; éléments affichés par
  `threadItems` du kit, stabilisés par `lib/assistant.ts` (lignes `memo`, liste virtualisée).
  Skills jointes : leur `SKILL.md`, à lire par l'agent (consigne `ai::assistant_prompt`,
  identique pour les deux agents), choisies par `/` dans la saisie (`slashQuery`,
  `matchSkills` de `lib/assistant.ts`) ou par le bouton. Aucun jeton ni clé : chaque CLI a sa
  connexion. Fin de tâche : `assistant_work` lit le worktree (statut sans descendre dans les
  dossiers non suivis, avance sur le commit de départ) à chaque fin de tour et quand les
  références du dépôt bougent ; voir (worktree ouvert sur ses modifications, ou comparaison
  de la branche), committer (message prérempli, rien n'est commité à la place de
  l'utilisateur), créer la PR (`git.createPullRequest`), abandonner (worktree et branche
  supprimés même avec des commits). Création, suppression et fin de tâche par
  `assistantActions` (`lib/actions.ts`).
  Secrets reconnaissables (mots de passe, jetons, clés, chaînes de connexion) masqués par
  `bestiaire_ai::redact` avant l'envoi et dans l'historique (`masked` sur l'entrée, consigne
  `MASK_RULE`). Agent dans la copie de travail (sans worktree) : dépôt tenu tant qu'un tour est
  en cours (`hold` de `store/operations.ts`, « Travail de l'assistant ») ; les demandes MCP
  confirmées le traversent (`throughAgentHold`), sinon l'agent qui les fait attendrait sa propre
  fin de tour.
- **Règle du poste pour l'IA** (`GITSUNE_AI`, `kit::ai_policy`, `Policy` de `bestiaire-ai`) :
  `off` coupe tout (le service `Ai` refuse, l'assistant et le serveur MCP aussi, le pont des
  outils d'écriture n'est pas publié, l'interrupteur « Fonctions IA » est éteint et masqué),
  `local` ne permet que le modèle local (ni assistant, ni service en ligne). Erreur
  `aiDisabled` (sujet : la variable) ; l'interface la lit par `ai_policy` (`store/aiPolicy.ts`).
- **Skills personnelles** (`gitsune-core::personal_skills`) : `~/.claude/skills`,
  `~/.copilot/skills` et `~/.agents/skills` (dossier commun à plusieurs assistants), éditées
  dans Réglages › Skills › Globales ; celles qu'une source partagée a déployées (manifeste des
  sources) restent en lecture seule. L'onglet Spécifiques mène aux déploiements dans les dépôts.
- **Fenêtre** : taille, position et état (agrandie, plein écran) enregistrés à la fermeture et
  rétablis au lancement par `tauri-plugin-window-state` (`.window-state.json` dans le dossier
  de configuration ; position ignorée si son écran n'est plus branché). La fenêtre est créée
  cachée (`visible: false`) et montrée au début de `setup`, une fois replacée, pour ne pas
  apparaître d'abord à sa taille par défaut ; la visibilité elle-même n'est pas mémorisée.
- **Caches en mémoire** (`history.rs`, `repo_stats.rs`) : l'ordre topologique de l'historique
  (gardé tant que les références ne bougent pas : une page ne lit plus que ses commits), les
  écarts en avance / en retard par paire de commits, et les lignes comptées par commit pour les
  statistiques (calculées sur plusieurs fils). Un commit ne change jamais : ces résultats restent
  justes.
- **Ordre de l'historique hors mémoire** (`history.rs`) : quand les références ont seulement
  avancé (commit, fetch, nouvelle branche, remise), seuls les nouveaux commits sont lus et
  insérés dans l'ordre connu ; au moindre doute (branche reculée, commits devenus
  inaccessibles, clone partiel), parcours complet. L'ordre est aussi écrit dans
  `.git/gitsune/history-order` (écriture atomique, erreurs ignorées) : la première ouverture
  après un redémarrage n'a pas à tout trier.
- **Parcours récents bornés** (`history::recent_commits`) : un revwalk trié de libgit2 lit
  toute la plage avant de rendre le premier commit ; activité de l'accueil, sessions
  d'agents, sujets récents (IA) et serveur MCP passent par un tas trié par date qui s'arrête
  à la limite ou à la date voulue.
- **Blame et historique** (`blame.rs`) : le blame est calculé à la demande, dans une vue
  chargée à la demande, jamais au-delà de 4 Mo ou 100 000 lignes. L'historique d'un fichier
  parcourt l'ordre en cache de `history.rs` par pages (au plus 20 000 commits examinés par
  appel, arbres lus une fois) ; l'historique d'une ligne enchaîne des blames limités à cette
  ligne et le diff d'un seul fichier par étape (30 au plus). La PR d'origine d'un commit est
  cherchée chez l'hébergeur pour le seul commit consulté, et gardée en mémoire.
- **Accueil et espaces de travail** (`stats.rs`, `lib/changeCounts.ts`) : résumés légers
  d'abord (branche, écarts, dernier commit : quelques millisecondes par dépôt, affichés
  aussitôt), puis les fichiers modifiés dépôt par dépôt (`change_count`, un statut complet
  chacun). Au plus 4 statuts complets à la fois dans tout le moteur, un seul calcul par dépôt
  même demandé deux fois (dépôt récent aussi dans un espace), fils qui se partagent les dépôts
  (un dépôt lent n'en retient pas d'autres), comptes gardés tant que l'index et HEAD ne
  bougent pas.
- **Index rafraîchi** (`index_refresh.rs`) : libgit2 ne remet jamais à jour les dates des
  fichiers dans l'index ; un fichier réécrit à l'identique (Visual Studio, antivirus,
  `core.autocrlf`…) est alors relu et haché à chaque statut. Après un statut lent (300 ms),
  l'index est rafraîchi en tâche de fond comme le fait `git status`, au plus une fois par
  dépôt toutes les 10 minutes, avec le protocole de Git : `index.lock` pris avant la lecture
  (jamais le rafraîchissement natif de libgit2, qui ne verrouille qu'à l'écriture et
  écraserait un `git add` fait entre-temps), copie rafraîchie, remplacement atomique. Index
  verrouillé ou géré par Git seul (index partagé, cache des non suivis, fsmonitor,
  `feature.manyFiles`) : rien n'est fait.
- **Worktrees** (`worktree.rs`) : liste lue sans statut de fichiers (HEAD de chaque copie),
  relue seulement quand les références du dépôt changent (`store/worktrees.ts`) ; le statut
  d'un worktree n'est calculé qu'au moment de le supprimer (modifications à perdre ?).
- **Mon travail** (`my_work.rs`, `providers/my_prs.rs`) : côté dépôts, ni réseau ni statut
  de fichiers (branches, écarts en cache de `history.rs`, une base commune pour une branche
  jamais poussée), plusieurs dépôts à la fois ; côté hébergeurs, une recherche par compte
  (GitHub : deux recherches dans une requête GraphQL ; GitLab, Azure DevOps : deux ou trois
  requêtes), gardée 5 minutes, jamais une requête par dépôt ou par PR.
- **Statut** (`diff.rs`) : les lignes +/- de chaque fichier sont gardées par versions comparées
  (blobs côté index ; blob de l'index, taille et date côté copie de travail) ; un fichier
  modifié il y a moins de 2 s est toujours recompté. Au-delà de 20 000 fichiers suivis, l'état
  est calculé sur plusieurs fils, par groupes de dossiers de premier niveau (un renommage
  indexé d'un groupe à l'autre apparaît alors comme suppression + ajout). Les fichiers non
  suivis sont listés un à un jusqu'à 3 000 ; au-delà, leurs dossiers restent d'un bloc
  (`directory`, comme `git status`), de même qu'un dépôt imbriqué.
- **Surveillance des fichiers** (`src-tauri/src/watch.rs`) : sous Linux (inotify, une
  surveillance par dossier), seuls les dossiers non ignorés par .gitignore sont surveillés,
  complétés quand des dossiers apparaissent ou que .gitignore change ; ailleurs, surveillance
  récursive. Partout, les changements de chemins ignorés et les simples lectures ne
  déclenchent pas de rafraîchissement. Anti-rebond glissant : un lot part après 300 ms sans
  événement, au plus tard après 2 s ; il est classé (copie de travail avec ses fichiers, au
  plus 500, index, HEAD/branches locales, autres références) et envoyé avec la date de son
  dernier événement.
- **Chargement à la demande** (`lib/lazyViews.ts`, `components/LazyViews.tsx`) : vues et
  dialogues lourds ou rares (conflits, PR, issues, statistiques, comptes, paramètres, aide…) et
  coloration syntaxique (Prism, `lib/highlight/lazy.ts`) sont chargés au premier besoin, puis
  préchargés pendant les temps morts. Découpage du bundle dans `vite.config.ts` : les moteurs
  (`demo.ts`, `tauri.ts`) et leurs dépendances restent hors du fichier commun, sinon le
  `await import` de `lib/backend/index.ts` bloquerait le démarrage.
- **Hébergeurs** : appels REST / GraphQL depuis Rust (reqwest) pour lister les dépôts d'un compte,
  les pull requests, leurs relectures et leurs vérifications, ainsi que les issues et les
  tableaux (`providers/issues.rs` : types communs et aiguillage selon l'hébergeur).
  **GitHub** passe par le module `github` du kit du Bestiaire (voir plus bas) : `github.rs`,
  `github_issues.rs`, `github_review.rs` ne sont que des enveloppes (compte de Gitsune et jeton
  du trousseau → `GitHubAccount`, `HostedRepo` → `RepoRef`, types du kit convertis en types du
  contrat commun par `kit::convert`, erreurs par `kit::error`). Restent propres à Gitsune :
  avatars des auteurs (GraphQL à alias), ajout d'une clé SSH (REST), organisations et leurs
  dépôts (`github_org.rs`, GraphQL envoyé par le client du kit), tâches de l'agent Copilot
  (`github_agents.rs`, REST).
  `gitlab_issues.rs` : API v4 ; un tableau GitLab est fait de listes d'étiquettes encadrées par
  « Open » et « Closed », déplacer une carte change donc les étiquettes et l'état de l'issue.
  `azure_issues.rs` : éléments de travail par WIQL puis lecture groupée des champs, textes HTML
  convertis en Markdown simple, tableaux de l'équipe par défaut (un par niveau de backlog ; la
  colonne fixe l'état associé). `bitbucket_issues.rs` : API 2.0 (filtres BBQL), sans tableaux.
  Une portée de jeton absente (`read:project`, `api`, « Work Items (Read) », `issue:write`…)
  donne l'erreur `missingScope`, qui nomme la portée à ajouter ; un suivi d'issues désactivé
  donne `issuesDisabled`.
- **Revue de pull requests** (`providers/review.rs` : types communs et aiguillage ;
  `github_review.rs`) : détail d'une PR lu en parallèle — GraphQL pour la conversation, les
  revues et les fils (`reviewThreads`), REST pour les fichiers et leurs patchs (pages de 100,
  1 000 fichiers au plus). La revue part d'un bloc (`POST /pulls/{n}/reviews` : décision,
  synthèse, commentaires de ligne avec `line`/`side`, `start_line` pour une plage, rattachés au
  `headSha` lu) ; réponses et résolution par mutations GraphQL. Interface : `PrReview`
  (chargée à la demande), store `prReview.ts` (commentaires en attente gardés jusqu'à l'envoi,
  revue de l'IA), `lib/prReview.ts` (patchs en blocs numérotés pour la coloration commune,
  réponse JSON de l'IA). Diff de tous les fichiers virtualisé, fils et remarques insérés à
  leur ligne. Revue IA (`ai_review_pr`) : patch annoté `R12 +` / `L7 -` pour des remarques bien
  placées, réponse JSON `{ summary, findings[] }`, fichiers de verrou résumés, rien de publié.
  GitLab (`gitlab_review.rs`) : discussions (`DiffNote` à leur ligne, discussions générales
  sans emplacement, notes système d'approbation en événements) ; la revue crée des brouillons
  (`draft_notes`, position `base`/`start`/`head` SHA avec `new_line` et/ou `old_line`, d'où
  `otherLine` pour une ligne de contexte) puis les publie d'un bloc (`bulk_publish`) avant
  `approve` ; pas de demande de changements dans l'API (fonction masquée). Azure DevOps
  (`azure_review.rs`) : un fil par commentaire (`threadContext` droite/gauche), statut
  actif/résolu par PATCH, votes du relecteur (10 approuvé, -5 en attente de l'auteur) ; l'API
  ne donne pas de patchs : `pr_diff::range_patches` (gitsune-core) les calcule dans le dépôt
  local entre la base de fusion et la tête, sinon `missingCommits` (l'interface invite au
  fetch). Fonctions absentes chez un hébergeur : `features` du détail, l'interface les masque.
- **Assistants IA** (`ai.rs`) : un catalogue décrit où chaque outil cherche ses fichiers
  (instructions, skills, prompts, agents, réglages ; un emplacement en plus = une ligne de
  `CATALOGUE`, et son miroir `lib/aiAssistants.ts` pour le moteur de démo et la création de
  fichiers). La recherche reste bornée : chemins connus testés un à un, dossiers connus listés,
  instructions imbriquées (`docs/AGENTS.md`…) trouvées dans l'index, puis par un parcours qui
  respecte .gitignore et s'arrête à 6 niveaux et 10 000 éléments (`truncated`). L'état Git vient
  de l'index et de l'arbre de HEAD déjà chargés (un `status` par fichier seulement si taille ou
  date diffèrent) : ~11 ms sur 3 000 fichiers, ~110 ms sur 120 000 (surtout le chargement de
  l'index par libgit2). L'accès aux fichiers (`read_repo_file`, `write_repo_file`,
  `delete_repo_file`) est limité à la copie de travail : chemin relatif sans `..`, hors de
  `.git`, ni absolu ni lecteur Windows, et le dossier existant le plus profond est résolu pour
  qu'un lien symbolique ne fasse pas sortir du dépôt (`unsafePath`) ; lecture limitée à 1 Mo
  (`fileTooLarge`) et au texte UTF-8 (`notText`). Ces briques servent au futur déploiement de
  skills partagées.
- **Issues citées par les commits** (`mentions.rs`) : en lisant une page d'historique, le moteur
  relève dans le message complet `#12`, `owner/depot#12`, `GH-12`, `AB#123` et les URL d'issues
  (`CommitSummary.issues`, avec `closes` après « Fixes », « Closes »…), sans réseau. L'interface
  (colonne « Issues » du graphe, détail d'un commit) prend titres et états dans ce que la vue
  Issues a déjà chargé (`store/issueTitles.ts`), puis demande les numéros inconnus visibles par
  lots (`issue_titles` : une requête GraphQL à alias chez GitHub, `iids[]` chez GitLab,
  `workitemsbatch` chez Azure, un filtre BBQL chez Bitbucket). Le moteur de démo porte le même
  analyseur (`lib/issueMentions.ts`).

## Paramètres d'un dépôt

Stockés dans le `.git/config` du dépôt (`repo_settings.rs`, commandes `repo_settings` /
`set_repo_settings`, store `store/repoSettings.ts`, sections de `RepoSettingsSections.tsx`).
Clés de Git quand elles existent, `gitsune.*` sinon ; les clés `gitsune.*` marquées « (h) »
se définissent aussi aux niveaux supérieurs (voir « Hiérarchie des règles ») :

| Réglage                            | Clés                                                                                                      | Utilisé par                                                                                                                    |
| ---------------------------------- | --------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| Branche principale (h)             | `gitsune.mainBranch`                                                                                      | `lib/mainBranch.ts` (avant Git Flow et develop, main, master, trunk) : bandeau « branche suivie disparue », état « fusionnée » |
| Branches protégées (h)             | `gitsune.protected` (plusieurs valeurs)                                                                   | cadenas (barre latérale, zone de commit), confirmation avant suppression ou poussée forcée (`actions.ts`)                      |
| Stratégie de pull                  | `pull.rebase`, `pull.ff=only`                                                                             | `git.pull` (sinon le réglage global) ; en avance rapide seulement, erreur `notFastForward`                                     |
| Élagage                            | `fetch.prune`                                                                                             | fetch manuel et automatique (sinon la configuration globale, sinon activé)                                                     |
| Récupération automatique (h)       | `gitsune.autoFetch` (minutes, `off`)                                                                      | onglet actif (`RepoView`) et onglets d'arrière-plan (`tabStatus.ts`)                                                           |
| Signature                          | `commit.gpgsign`, `gpg.format`, `user.signingkey`, `gpg.program` / `gpg.ssh.program` / `gpg.x509.program` | moteur (`signing.rs`)                                                                                                          |
| Langues du correcteur (h)          | `gitsune.spellLanguages`                                                                                  | zone de commit (sinon les langues des réglages)                                                                                |
| Convention (h)                     | `gitsune.convention`, `gitsune.conventionTypes`, `gitsune.conventionScopes`, `gitsune.blockNonConforming` | zone de commit (`lib/commitConvention.ts`, `CommitConvention.tsx`)                                                             |
| Longueur du résumé (h), modèle     | `gitsune.maxSummary`, `commit.template`                                                                   | compteur ; message prérempli (lignes `#` en indication)                                                                        |
| Masquées, portée à l'ouverture (h) | `gitsune.hidden` (plusieurs valeurs), `gitsune.defaultScope`                                              | barre latérale, étiquettes et historique du graphe                                                                             |

- **Récupération automatique, fenêtre réduite ou masquée** : elle est cadencée par des minuteries
  JavaScript, que les webviews ralentissent puis suspendent quand la fenêtre est cachée.
  `tauri.conf.json` les en empêche : `backgroundThrottling: disabled` (WKWebView, macOS 14+) et,
  pour WebView2 (Windows), `additionalBrowserArgs` (qui remplace les options par défaut de wry,
  reprises : `msWebOOUI,msPdfOOUI,msSmartScreenProtection`) avec
  `--disable-background-timer-throttling`, `--disable-renderer-backgrounding` et la fonction
  `IntensiveWakeUpThrottling` désactivée. Filet de sécurité partout (Linux compris) : au retour
  sur la fenêtre (`focus`, `visibilitychange`), un fetch en retard part aussitôt
  (`RepoView`, `useTabMonitor`).
- **Hiérarchie des règles** (`rules.rs`, miroir `lib/ruleLevels.ts` pour la démo et
  l'affichage) : les clés (h) existent à trois niveaux, tous en configuration Git. **Commun** :
  `<config de l'application>/common.gitconfig` (`RuleFiles::common`), inclus par
  `[include] path = …` dans la configuration globale (`~/.gitconfig`, trouvée par
  `identity::global_config_file`) à la première règle commune ou d'espace (avant les
  `includeIf` : pour `git`, la dernière valeur d'une clé simple l'emporte), jamais retiré (un
  fichier vide ne gêne pas). **Espace de travail** :
  `<config de l'application>/workspaces/<nom>-<empreinte>.gitconfig`, inclus par Git grâce à
  `[includeIf "gitdir:<dossier>/"] path = …` (`gitdir/i:` sous Windows, `/` comme séparateur ;
  caractères `*?[` échappés partout, Windows compris) ajouté à la première règle ; quand
  l'espace n'a plus de règle, le fichier reste (vide) avec son entrée, retirés seulement à la
  suppression de l'espace ; seule la valeur qui vise ce fichier est touchée (un autre `path`
  de l'utilisateur sous la même condition reste). **Dépôt** : `.git/config`. Les fichiers de
  Gitsune (commun, espaces) sont **régénérés entiers** à chaque enregistrement
  (`repo_settings::rules_text` : texte déterministe, section `[gitsune]` seule, valeurs
  échappées par `config_text::quote_value`) et écrits d'un coup (fichier temporaire du même
  dossier puis renommage) ; ils n'incluent rien et se lisent seuls. Dans `~/.gitconfig`,
  Gitsune n'ajoute ou ne retire que ses entrées `include.path` / `includeIf.<condition>.path`
  (libgit2, qui n'écrit que dans ce fichier) ; une section vidée perd son en-tête
  (`config_text::prune_empty_sections` : seulement la ligne d'en-tête de cette section, s'il ne
  reste ni clé ni commentaire jusqu'à l'en-tête suivant ; le reste du fichier est conservé
  octet pour octet, CRLF compris ; modification sous le verrou `.gitconfig.lock` de Git, à
  travers un lien symbolique). Les clés `gitsune.*` d'un fichier inclus par l'utilisateur
  (règles d'équipe) ne sont donc ni prises pour des règles communes ni modifiées. Un échec
  d'écriture dans `~/.gitconfig` (fichier en lecture seule…) est seulement journalisé : Gitsune
  applique ses fichiers de toute façon, seul `git` ne les voit pas. **Migration** : les premières
  versions écrivaient les règles communes dans `~/.gitconfig` même ; si ses entrées propres
  (`include_depth() == 0`) en contiennent et que le fichier commun n'existe pas, elles y sont
  déplacées (puis retirées de `~/.gitconfig`, en-tête `[gitsune]` vidé compris), une fois par
  processus, à la première lecture des règles communes (`migrate_once` : ensuite plus aucun
  coût à l'ouverture d'un dépôt). Résolution (`rules::effective`) :
  listes réunies sans doublon ; valeurs simples (branche principale, portée, récupération,
  langues, longueur du résumé) et groupe convention (convention, types, portées, blocage)
  du niveau le plus proche qui les définit (`gitsune.convention = none` et
  `gitsune.defaultScope = last` s'écrivent pour ne pas hériter ; le groupe convention n'est
  défini que par `gitsune.convention` : des types ou un blocage seuls, restes de la 0.2, ne
  comptent pas et ne sont plus écrits sans convention) ; `gitsune.inherit = false`
  dans le dépôt : lui seul compte. Un seul espace : le plus précis parmi ceux que l'interface
  passe (`workspaces`, simple comparaison de chemins) ; libgit2 n'évalue pas `includeIf` sur
  un fichier ouvert seul.
  `RepoSettingsInfo` donne chaque niveau (`settings`, `workspace`, `common`), `inherit` et
  `effective`, que lisent toutes les vues (cadenas, graphe, zone de commit, fetch
  automatique…) ; une règle commune ou d'espace modifiée relit les dépôts chargés et rafraîchit
  le graphe de ceux dont les branches masquées effectives ont changé (les motifs font partie de
  la clé du cache de `history.rs`). Éditeurs : Réglages › Règles communes (choix du niveau :
  commun ou un espace, aussi par « Règles… » dans Réglages › Git › Espaces de travail) et
  les sections du dépôt, qui montrent les valeurs héritées avec leur niveau.
- **Motifs** (`lib/branchPatterns.ts`, miroir de `repo_settings::glob_match`) : `*` couvre
  n'importe quels caractères, `/` compris, `?` un seul ; un motif vise le nom court d'une
  branche locale ou distante, avec ou sans le remote ; jamais les tags ni `origin/HEAD`.
- **Branches masquées** : l'interface transmet les motifs dans `LogOptions.hidden` (rien quand
  la bascule de la barre latérale les montre) ; le moteur retire leurs références des sommets
  parcourus. Les motifs font partie de l'instantané de `history.rs` (cache en mémoire et
  fichier `history-order`, format v2) : changer de motifs ou basculer met à jour l'ordre par
  morceaux, sans relire tout l'historique. HEAD reste toujours parcourue.
- **Jira** (facultatif ; module `jira` du kit du Bestiaire, voir plus bas, enveloppé par
  `src-tauri/src/jira.rs`) : sites Cloud (e-mail + jeton d'API) ou Server / Data Center (jeton
  personnel, identifiant + mot de passe, anonyme), hébergement choisi par l'utilisateur ; un
  serveur interne (adresse privée), ou un site joint à travers un VPN ou un proxy d'entreprise
  (Zscaler…) qui répond par une adresse privée, doit être déclaré « Réseau local ou proxy
  d'entreprise » (`localNetwork`, proposé pour tout type de site), sinon le client du kit le
  refuse (`blocked`). Un site déclaré Server / Data Center qui est en fait Jira Cloud (410 sur
  l'ancienne recherche, retirée de Cloud) est reconnu par le kit, qui repasse par
  `/rest/api/3/search/jql` ; le test de connexion le signale. Les sites, sans secret, sont
  gardés par l'interface (`store/jira.ts`) ; le jeton va au trousseau (`jira:<site>:token`) et
  n'en ressort jamais vers l'interface ; chaque commande donne le site au connecteur du kit
  (un seul, partagé, sites ajoutés ou remplacés sous verrou). Chaque site actif ajoute une
  règle de lien (`lib/jira.ts`) qui repère ses clés ; les tickets visibles sont demandés par
  lots (`key in (…)`, clés introuvables retirées puis requête relancée), mis en cache
  (`store/jiraIssues.ts`, 10 min) et le site n'est pas réinterrogé avant 2 min après une
  erreur. « Mon travail » : `my_issues` du kit (assignés, pas terminés). Tickets au format du
  kit (`JiraIssue` de `@bestiaire/connectors`).
- **Comparaison** (`compare.rs`) : deux révisions résolues par `revparse` (branche, tag, SHA,
  `stash@{n}`, `HEAD~3`), diff arbre contre arbre (`diff::range_diff`, renommages détectés),
  directe ou depuis le point de divergence (`merge_base`), écart en commits par
  `graph_ahead_behind`. Le diff d'un fichier passe par `DiffTarget::Range`. Extraction de
  fichiers (`checkout_files`, comme `git checkout <rév> -- fichiers` : index et copie de
  travail, chemins vérifiés par `ai::safe_path`, absents de la révision supprimés) et patch
  des fichiers choisis (`compare_patch`, applicable par `git apply`). Interface : vue
  `CompareView` (chargée à la demande), liste virtualisée.
- **Signature** (`signing.rs`) : comme Git, le commit est écrit dans un tampon
  (`commit_create_buffer`), signé (`gpg --status-fd=2 -bsau <clé>` sur l'entrée standard, ligne
  `SIG_CREATED` exigée ; `ssh-keygen -Y sign -n git -f <clé> <fichier>`, signature dans
  `<fichier>.sig`, forme attendue aussi par les remplaçants comme `op-ssh-sign` ; clé SSH donnée
  en clair : fichier temporaire et `-U` ; fichiers temporaires dans `.git`, pas dans `%TEMP%` où
  Windows redirige les fichiers créés par un programme empaqueté comme 1Password du Store),
  enregistré (`commit_signed`), puis la branche (ou HEAD
  détachée) avancée avec son reflog. Sans `commit.gpgsign`, `repo.commit` comme avant. Concerne
  commit, amend, commit de fusion, cherry-pick, revert et leur suite après conflits (pas les
  remises, ni les étapes de rebase qui passent par libgit2). Les phrases de passe restent chez
  gpg-agent ou l'agent SSH. Échec : erreur `signingFailed` (programme en sujet, sortie d'erreur
  en détail). `signing_keys` liste `gpg --list-secret-keys --with-colons` et les clés de
  `~/.ssh` ; `test_signing` signe un court texte. `CommitDetail.signed` : en-tête `gpgsig`
  présent (non vérifié).

## Sources partagées (hooks et skills d'équipe)

`gitsune-core/src/sources.rs` (sans Tauri : l'application lui passe ses dossiers) gère des
sources : un dépôt Git ou un dossier (chemins Windows et UNC compris) qui fournit `hooks/`,
`skills/<nom>/SKILL.md`, `instructions/<nom>.md` (en-tête facultatif : `title`, `description`,
`applyTo`) et un `gitsune-pack.json` facultatif. Dossiers de skills reconnus (`skill_roots`) :
`skills/`, et les dispositions des assistants pour une source organisée comme un projet,
`.claude/skills/` et `.github/skills/` (sinon la racine, dépôt dédié) ; instructions dans
`instructions/` ou `.github/instructions/` (`<nom>.instructions.md`, Copilot). Option
`recursive` d'une source (« Sous-dossiers ») : skills cherchées à toute profondeur (bornée)
dans ces dossiers, pour un rangement par thème (`skills/dotnet/revue/SKILL.md`) ; une skill
garde le nom de son dossier (`dir`, dossier déployé, unique par source) et son chemin dans la
source (`path`), par lequel le moteur la lit (`skill_source_dir`).

- **Copie locale** dans `<données de l'application>/sources/<id>` : un clone extrait sur la
  version visée (HEAD détachée) pour Git — canal « stable » : plus grand tag `vX.Y.Z` (sans
  pré-version ; un dépôt sans tag passe au canal continu à l'ajout), canal « continu » :
  `origin/<branche>` (branches proposées par `SourcesStore::branches`) — ou une copie pour un dossier, refaite
  à côté puis échangée par renommage (`<id>.prev` garde la précédente). Un partage hors ligne
  (`sourceUnavailable`) laisse la dernière copie en service. Le chemin ne change jamais : les
  hooks globaux et les liens de skills suivent les mises à jour sans copie.
- **Vérification** au démarrage (15 s après, sans bloquer l'interface), à l'intervalle choisi
  (6 h par défaut) et à la demande ; une seule opération à la fois (verrou du magasin). Git :
  fetch des branches et tags (avec l'identification HTTPS directe et les comptes), version
  visée, journal des commits entre les deux (50 au plus). Politique « automatique » : appliquée
  aussitôt ; « proposer » (par défaut dès que la source fournit des hooks, du code exécuté) :
  signalée dans le centre de notifications, appliquée par « Mettre à jour ». « Revenir » extrait
  la version précédente (Git) ou rééchange les dossiers. Les hooks récupérés sont rendus
  exécutables (Unix).
- **Hooks globaux** : `GlobalHooks.source` ; le dossier global pointe vers `<copie>/hooks`.
- **Modèles de hooks** (`src/lib/hookTemplates/*.sh`, liste dans `src/lib/hookTemplates.ts`) :
  scripts `sh` + awk autonomes (mawk, awk BSD de macOS, gawk de Git for Windows), réglés par
  `git config gitsune.*`. Les tris réécrivent l'index (`git show :f | awk`, `hash-object -w`,
  `update-index --cacheinfo`) puis la copie de travail seulement si elle n'a pas d'autre
  modification ; le moteur relit l'index après `pre-commit`. Ajouté à un hook existant, un
  modèle va dans une section `( … ) || exit 1` avant le `exit 0` final. Testés pour de vrai
  par `crates/gitsune-core/tests/hook_templates.rs` (Unix).
- **Skills** : déployées dans `~/.claude/skills/<dossier>`, `~/.copilot/skills/<dossier>` et
  `~/.agents/skills/<dossier>` (`SkillTarget`)
  (assistants choisis par source, skills exclues une à une) par lien symbolique (Unix), jonction
  `mklink /J` (Windows : ni droits d'administrateur ni mode développeur) ou, à défaut, copie.
  Chaque déploiement est noté dans `sources-manifest.json` (chemin, mode, empreintes FNV-1a du
  contenu pour les copies). Gitsune ne touche jamais un dossier absent du manifeste (conflit
  « étranger ») ; une copie modifiée sur place n'est plus mise à jour (« Garder le mien » /
  « Remplacer ») ; « Retirer » n'enlève que ce qu'il a créé (un lien est retiré sans toucher à
  sa cible).
- **Configuration** : `sources.json` (dossier de configuration, aucun secret) ; le journal note
  ajouts, vérifications, mises à jour et déploiements, URL sans identifiants.

### Éléments déployés dans un dépôt

`gitsune-core/src/repo_sources.rs` déploie des éléments d'une source dans un dépôt, depuis la
page « Assistants IA » de ses paramètres :

- **Destinations** : skill dans `.claude/skills/<nom>` ou `.github/skills/<nom>` ; hooks ;
  instructions en **bloc géré** dans `AGENTS.md`, `CLAUDE.md`, `CLAUDE.local.md` ou
  `.github/copilot-instructions.md`, ou en fichier Copilot entier
  `.github/instructions/<source>-<nom>.instructions.md` (en-tête `applyTo`, `**` par défaut).
- **Modes** : « local » (pour soi : lien, jonction ou copie, ajouté à `.git/info/exclude` ;
  hooks : `core.hooksPath` vers la copie de la source, refusé si un autre réglage existe) ou
  « partagé » (vrais fichiers, à commiter, jamais de lien ; hooks copiés dans `.githooks`).
  Les blocs de `AGENTS.md`, `CLAUDE.md` et des instructions Copilot sont toujours partagés,
  celui de `CLAUDE.local.md` toujours local. Noms vérifiés (`safe_skill_dir`), accès aux
  fichiers par `safe_path` ; un chemin déjà présent et inconnu du manifeste n'est jamais
  écrasé (`foreignPath`).
- **Manifeste** `.git/gitsune/deployed.json` (jamais commité) : source, élément, destination,
  mode, chemin, version déployée (et son libellé), empreinte FNV-1a de chaque fichier écrit —
  pour un bloc, une seule entrée : sa clé et l'empreinte de son contenu —, version ignorée.
- **Blocs gérés** :

  ```text
  <!-- gitsune:begin equipe/conventions@v1.4.0 -->
  …contenu de instructions/conventions.md (sans son en-tête)…
  <!-- gitsune:end equipe/conventions -->
  ```

  Ajouté en fin de fichier (après une ligne vide) ; une mise à jour ne remplace que le bloc,
  fins de ligne (CRLF) conservées ; le retrait n'enlève que le bloc. Des balises mal formées
  (début sans fin, fin inattendue) sont une erreur (`managedBlock`), jamais réparées. La même
  lecture existe côté interface (`src/lib/managedBlocks.ts`) : badge « bloc géré » et alerte de
  l'éditeur quand on modifie l'intérieur d'un bloc.

- **Après une mise à jour de source** (`refresh_repos`, appelé par l'interface pour les onglets
  et dépôts récents, 50 au plus, sous le verrou du magasin) : liens et hooks locaux suivent
  seuls ; copies locales inchangées rafraîchies ; un élément modifié depuis son déploiement
  (empreinte différente) n'est jamais écrasé et devient un **conflit** (« Garder le mien » note
  le contenu actuel comme référence, « Prendre la nouvelle version » réécrit, « Voir le diff »).
  Les fichiers partagés ne sont **jamais** modifiés sans accord : le bandeau du dépôt propose
  « Voir », « Appliquer » (au besoin sur une nouvelle branche
  `chore/gitsune-sources-<version>`), « Plus tard » (pour la session) et « Ignorer cette
  version » (noté dans le manifeste) ; les fichiers écrits attendent ensuite un commit.

## Kit du Bestiaire (code partagé de la suite)

Le code commun aux applications de la suite vient du dépôt `bestiaire`, en sous-module
`vendor/bestiaire` (`git submodule update --init` après un clone ; documentation :
`vendor/bestiaire/docs/KIT.md`). Un défaut s'y corrige **dans le dépôt `bestiaire`**, jamais
dans `vendor/`, puis on monte le sous-module (`build(kit): …`), toujours sur un commit de
`main` du kit : ses PR sont fusionnées en « squash » et leur branche supprimée, un commit de
branche devient injoignable et la mise à jour du sous-module échoue (« object not found »).

- **Rust** : dépendances `path` (`Cargo.toml`, `[workspace.dependencies]`), le sous-module exclu
  de l'espace de travail (`exclude = ["vendor"]`, il a le sien) ; `cargo clippy --workspace`
  ne l'analyse pas (CI du kit). `bestiaire-net` : client HTTP (rustls, user agent
  `Gitsune/x.y.z` par `kit::client_config`, reprises sur 429 / 503 selon `Retry-After`,
  internet public seulement sauf déclaration) ; `bestiaire-connectors` : modules `github` et
  `jira` ; `bestiaire-analysis` : lecture des fichiers SARIF (vue Sécurité, erreur `invalidSarif`). `src-tauri/src/kit.rs` convertit leurs erreurs codées (`notFound` →
  `providerNotFound`, `api` → `providerApi`… ; nouveaux : `ssoRequired`, `rateLimited`,
  `blocked`, `issueNotFound`, `pullRequestNotFound`, `deviceCodeExpired`,
  `authorizationDenied`, `deviceFlowDisabled`) et leurs types (même sérialisation que le
  contrat commun). `bestiaire-ai` : couche IA (fournisseurs, flux, Copilot CLI) par le service
  `Ai` de `kit::ai`, qui lui prête le trousseau de Gitsune (`SecretStore` adapté à
  `bestiaire-secrets`, même service `gitsune`, mêmes noms `ai:<fournisseur>`) ;
  `kit::ai_error` convertit ses codes (`aiProvider` remplace `providerApi` pour l'IA,
  `processFailed` → `commandFailed`, `internal` → `task`, `aiKeystore` →
  `keyringUnavailable` ; un test vérifie que chaque code a sa traduction). reqwest 0.13 comme
  le kit (Azure DevOps, GitLab, Bitbucket et mises à jour gardent leur client
  `providers::client()`).
- **Un GitHub Enterprise Server** est un hôte saisi par l'utilisateur : la protection du kit
  contre les adresses locales et privées est levée pour lui (`local_network`), jamais pour
  github.com.
- **TypeScript** : alias `@bestiaire/*` (`vite.config.ts`, `tsconfig.app.json`) vers les
  sources de `vendor/bestiaire/packages/*`. `@bestiaire/connectors` donne le type `JiraIssue`
  et les aides `suggestDeployment`, `looksLocal`, `atlassianDate` ; `@bestiaire/ai` les types
  de la couche IA (`AiProvider`, `AiKeyStatus`, `CopilotStatus`…), le catalogue des modèles
  (`catalog.json`, d'où `resolveJsonModule` dans `tsconfig.app.json`) et `withoutThinking`,
  `withoutFence`, `promptLanguage`. Les moteurs (`tauri.ts`,
  `demo.ts`) n'en importent que des types (découpage, `scripts/check-bundle.mjs`). ESLint et
  Prettier ignorent `vendor/`.
- **CI** : `actions/checkout` avec `submodules: true`, sans jeton (le dépôt `bestiaire` est
  public) ; `vendor/**` et
  `.gitmodules` dans les filtres de chemins.

| Repris dans le kit                                  | Depuis Gitsune                                                                                 | Enveloppe dans Gitsune                                          |
| --------------------------------------------------- | ---------------------------------------------------------------------------------------------- | --------------------------------------------------------------- |
| `bestiaire_connectors::github`                      | `providers/{github,github_issues,github_review,github_org,my_prs}.rs`, `accounts.rs` (ae9906a) | `providers/github*.rs`, `my_prs.rs`, `github_login.rs`          |
| `bestiaire_connectors::jira`                        | branche `claude/jolly-turing-klsrc2` (2bfee43) `src-tauri/src/jira.rs`                         | `src-tauri/src/jira.rs` (interface reprise de la même branche)  |
| `bestiaire-net`                                     | `providers/mod.rs` (`client`, `check_status`, `net_error`)                                     | `kit.rs` (`client_config`)                                      |
| `bestiaire-ai`                                      | `src-tauri/src/ai.rs` (transport), `copilot.rs`, `commands.rs` (`ai_*`, `copilot_*`) (d1e8270) | `ai.rs` (consignes), `commands.rs`, `kit.rs` (`ai`, `ai_error`) |
| `@bestiaire/ai` (catalogue, `withoutFence`…)        | `src/lib/assist.ts` (d1e8270)                                                                  | `src/lib/assist.ts` (lecture propre à Gitsune)                  |
| `@bestiaire/connectors` (`hostedRules`, `linkify`…) | `src/lib/links.ts` (ae9906a)                                                                   | `src/lib/links.ts` reste la version utilisée                    |

## Journal de l'application et centre de notifications

- **Fichiers** : `gitsune.log` dans le dossier des journaux du système (macOS
  `~/Library/Logs/<identifiant>`, Windows `%LOCALAPPDATA%\<identifiant>\logs`, Linux
  `~/.local/share/<identifiant>/logs`), via `tauri-plugin-log` : 1 Mo par fichier, les 5 plus
  récents gardés, heure locale. Modules de Gitsune au niveau « info », dépendances à partir de
  « warn » (`src-tauri/src/applog.rs`).
- **Contenu** : chaque commande en échec (le point d'entrée unique `call` de
  `src/lib/backend/tauri.ts` la note avec le dépôt et la durée), le résumé des opérations Git
  (fetch, pull, push, commit, checkout…), les erreurs non rattrapées de l'interface, les
  échecs des récupérations automatiques, les erreurs du watcher, les paniques. Commande
  `log_frontend` limitée à 60 entrées par minute.
- **Secrets** : tout texte passe par `applog::sanitize` avant d'être écrit (identifiants dans
  les URL, en-têtes `Authorization`, `Bearer`, jetons GitHub / GitLab / Bitbucket).
- **Récupérations** : une coupure en plein transfert (« early EOF », connexion
  réinitialisée, délai) donne le code `transportInterrupted` et une seconde tentative
  automatique après 1,5 s (`remote::fetch_remote`, donc aussi le fetch d'un pull). L'échec
  d'un pull indique l'étape en cause : récupération, fusion / rebase ou hook.
- **Notifications** : `notify.*` et les opérations avec progression (`src/store/toasts.ts`)
  alimentent aussi l'historique (`src/store/notifications.ts`, 300 entrées, persistant), avec
  le dépôt concerné ; `notify.flash` sert aux retours sans intérêt pour l'historique
  (« Copié »). La cloche de la barre d'onglets (`NotificationCenter.tsx`) le relit.
