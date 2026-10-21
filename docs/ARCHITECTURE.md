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

## Moteur

- **libgit2 embarqué** (`git2` avec `vendored-libgit2`) : aucune installation de Git n'est
  nécessaire pour lire et modifier les dépôts, ni pour cloner, récupérer et pousser (HTTPS et SSH).
- **Identifiants** : pour une opération réseau, le compte choisi pour le dépôt (sinon le premier
  compte de l'hôte) fournit le jeton HTTPS ; en SSH : agent, clé du compte (phrase de passe dans le
  trousseau), puis clés usuelles de `~/.ssh`. Les secrets ne quittent jamais le moteur.
- **Git LFS** n'est pas géré par libgit2 : les installateurs embarquent une distribution Git
  portable (`npm run git:bundle`, dugite-native, avec git-lfs) utilisée uniquement pour LFS ; à
  défaut, le Git installé sur le système.
- **Hébergeurs** : appels REST / GraphQL depuis Rust (reqwest) pour lister les dépôts d'un compte,
  les pull requests, leurs relectures et leurs vérifications, ainsi que les issues et les projets
  GitHub (`providers/issues.rs` aiguille selon l'hébergeur ; `github_issues.rs` : GraphQL pour la
  lecture et les projets v2, REST pour créer et modifier une issue). Une portée de jeton absente
  (`read:project`, `project`) donne l'erreur `missingScope`, qui nomme la portée à ajouter.
