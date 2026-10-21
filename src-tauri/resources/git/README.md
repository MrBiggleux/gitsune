# Git embarqué (facultatif)

Gitsune utilise **libgit2**, compilé dans l'application : clonage, récupération, poussée,
fusion, rebase, remises… fonctionnent sans rien installer.

Ce dossier accueille en plus une distribution portable de **Git** avec **Git LFS**
(archives [dugite-native](https://github.com/desktop/dugite-native), celles de GitHub
Desktop), pour ce que libgit2 ne sait pas faire : les transferts Git LFS (`git lfs pull`).

- `npm run git:bundle` la télécharge pour le système courant (les installateurs l'embarquent
  dans `resources/git`) ; `npm run app:build` le fait s'il manque.
- Le moteur cherche `git` dans `cmd/git.exe` (Windows) ou `bin/git`, et `git-lfs` dans
  `libexec/git-core` ou `bin` ; à défaut, ceux du `PATH`.
- Le contenu téléchargé n'est pas suivi par Git (voir `.gitignore`).
