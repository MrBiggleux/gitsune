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
  par `lib/actions.ts`, qui affiche le résultat et recharge le dépôt.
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
- **Thèmes** : variables CSS par palette (`data-palette`) et famille (`data-kind`) sur `<html>`.
- **Rechargements** (`store/repos.ts`) : après un changement de fichier, l'historique n'est relu
  que si les références, HEAD, les remises ou la portée du graphe ont changé ; les données
  identiques gardent le même objet, pour que les composants ne se re-rendent pas. Les longues
  listes (graphe, fichiers modifiés) sont virtualisées.

## Moteur

- **libgit2 embarqué** (`git2` avec `vendored-libgit2`) : aucune installation de Git n'est
  nécessaire pour lire et modifier les dépôts, ni pour cloner, récupérer et pousser (HTTPS et SSH).
- **Identifiants** : pour une opération réseau, le compte choisi pour le dépôt (sinon le premier
  compte de l'hôte) fournit le jeton HTTPS ; en SSH : agent, clé du compte (phrase de passe dans le
  trousseau), puis clés usuelles de `~/.ssh`. Les secrets ne quittent jamais le moteur.
- **Git LFS** n'est pas géré par libgit2 : les installateurs embarquent une distribution Git
  portable (`npm run git:bundle`, dugite-native, avec git-lfs) utilisée uniquement pour LFS ; à
  défaut, le Git installé sur le système.
- **Caches en mémoire** (`history.rs`, `repo_stats.rs`) : l'ordre topologique de l'historique
  (gardé tant que les références ne bougent pas : une page ne lit plus que ses commits), les
  écarts en avance / en retard par paire de commits, et les lignes comptées par commit pour les
  statistiques (calculées sur plusieurs fils). Un commit ne change jamais : ces résultats restent
  justes.
- **Hébergeurs** : appels REST / GraphQL depuis Rust (reqwest) pour lister les dépôts d'un compte,
  les pull requests, leurs relectures et leurs vérifications, ainsi que les issues et les
  tableaux (`providers/issues.rs` : types communs et aiguillage selon l'hébergeur).
  `github_issues.rs` : GraphQL pour la lecture et les projets v2, REST pour créer et modifier.
  `gitlab_issues.rs` : API v4 ; un tableau GitLab est fait de listes d'étiquettes encadrées par
  « Open » et « Closed », déplacer une carte change donc les étiquettes et l'état de l'issue.
  `azure_issues.rs` : éléments de travail par WIQL puis lecture groupée des champs, textes HTML
  convertis en Markdown simple, tableaux de l'équipe par défaut (un par niveau de backlog ; la
  colonne fixe l'état associé). `bitbucket_issues.rs` : API 2.0 (filtres BBQL), sans tableaux.
  Une portée de jeton absente (`read:project`, `api`, « Work Items (Read) », `issue:write`…)
  donne l'erreur `missingScope`, qui nomme la portée à ajouter ; un suivi d'issues désactivé
  donne `issuesDisabled`.
- **Issues citées par les commits** (`mentions.rs`) : en lisant une page d'historique, le moteur
  relève dans le message complet `#12`, `owner/depot#12`, `GH-12`, `AB#123` et les URL d'issues
  (`CommitSummary.issues`, avec `closes` après « Fixes », « Closes »…), sans réseau. L'interface
  (colonne « Issues » du graphe, détail d'un commit) prend titres et états dans ce que la vue
  Issues a déjà chargé (`store/issueTitles.ts`), puis demande les numéros inconnus visibles par
  lots (`issue_titles` : une requête GraphQL à alias chez GitHub, `iids[]` chez GitLab,
  `workitemsbatch` chez Azure, un filtre BBQL chez Bitbucket). Le moteur de démo porte le même
  analyseur (`lib/issueMentions.ts`).
