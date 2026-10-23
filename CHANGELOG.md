# Changelog

## 0.2.0 (2026-10-23)


### ✨ Nouveautés

* **moteur:** moteur Git embarqué (libgit2), rien d’autre à installer sous Windows, macOS et Linux
* **onglets:** onglets et groupes d’onglets (nom, couleur, repli), renommage et réordonnancement au pointeur ou au clavier
* **accueil:** dépôts récents et épinglés, statistiques, carte d’activité et espaces de travail
* **palette:** palette de commandes et ouverture rapide des dépôts connus
* **graphe:** graphe des commits coloré par branche et virtualisé, avec recherche, avatars et portée par branche
* **graphe:** colonne Issues et références de tickets cliquables dans l’historique
* **diff:** diff unifié ou côte à côte, coloration syntaxique, symboles invisibles, arborescence des fichiers et avant/après des médias
* **commit:** stage par fichier ou par bloc, amend, commit puis push et branche ciblée affichée dans la zone de commit
* **commit:** Conventional Commits, correcteur orthographique, modèle de message et signature des commits (OpenPGP, SSH, X.509)
* **branches:** branches, tags et stashes ; merge, rebase, cherry-pick, revert et reset depuis les menus
* **branches:** branche suivie modifiable, alerte quand elle est supprimée et détection des fusions par squash ou par rebase
* **conflits:** assistant de résolution conflit par conflit (la nôtre, la leur, les deux, l’origine)
* **comptes:** comptes GitHub, Azure DevOps, GitLab et Bitbucket, jetons dans le trousseau du système et clés SSH
* **pr:** pull requests avec relectures, vérifications (CI) et piles de PR
* **issues:** issues et tableaux GitHub, GitLab, Azure Boards et Bitbucket
* **dépôt:** paramètres du dépôt : branches protégées et masquées, stratégie de pull, récupération automatique et messages
* **git-flow:** Git Flow, compatible avec git flow
* **lfs:** Git LFS, éditeurs .gitignore et .gitattributes
* **hooks:** hooks des opérations de Gitsune, activables un par un, et hooks globaux
* **sources:** sources partagées de hooks, de skills et d’instructions pour toute l’équipe
* **ia:** page « Assistants IA » : instructions, skills et prompts de Claude, Copilot, Codex, Cursor…
* **clone:** liens « Ouvrir avec… » des hébergeurs et URL du presse-papier
* **terminal:** terminal dans le dépôt, en administrateur sous Windows
* **notifications:** centre de notifications et journal des erreurs en fichiers
* **aide:** aide intégrée et notes de version affichées après une mise à jour
* **interface:** thèmes clairs et sombres, panneaux redimensionnables, interface en français, anglais et serbe

### 🐛 Corrections

* **réseau:** identification HTTPS directe (WinHTTP) et nouvelle tentative après un transfert interrompu

### ⚡ Performances

* historique incrémental et paginé, cache du statut et vues chargées à la demande
