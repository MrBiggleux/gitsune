# Changelog

## [0.5.0](https://github.com/MrBiggleux/gitsune/compare/v0.4.0...v0.5.0) (2026-11-05)


### ✨ Nouveautés

* **accueil:** badge des relectures en attente et notification des nouvelles demandes ([fda33ee](https://github.com/MrBiggleux/gitsune/commit/fda33ee2a71f55faf3af556a138b95f058b64152))
* **accueil:** vue « Mon travail », branches à pousser et pull requests de tous les comptes ([fda33ee](https://github.com/MrBiggleux/gitsune/commit/fda33ee2a71f55faf3af556a138b95f058b64152))
* **aide:** notes de version dans la langue de l'interface ([fda33ee](https://github.com/MrBiggleux/gitsune/commit/fda33ee2a71f55faf3af556a138b95f058b64152))
* **app:** mises à jour automatiques depuis le site Bestiaire et relecture des PR d'organisation dans Gitsune ([fda33ee](https://github.com/MrBiggleux/gitsune/commit/fda33ee2a71f55faf3af556a138b95f058b64152))
* **azure:** connexion Microsoft Entra ID et compte Windows ; PR d'organisation GitLab et Azure DevOps ([fda33ee](https://github.com/MrBiggleux/gitsune/commit/fda33ee2a71f55faf3af556a138b95f058b64152))
* **branches:** ouvrir une branche chez l'hébergeur depuis son menu ([fda33ee](https://github.com/MrBiggleux/gitsune/commit/fda33ee2a71f55faf3af556a138b95f058b64152))
* **branches:** signaler les branches distantes déjà fusionnées ([fda33ee](https://github.com/MrBiggleux/gitsune/commit/fda33ee2a71f55faf3af556a138b95f058b64152))
* **comparaison:** comparer deux branches, tags, commits ou stashs et extraire des fichiers pour un hotfix ([9ccb2c9](https://github.com/MrBiggleux/gitsune/commit/9ccb2c9d3ea06db0753b7c2001b5df9e189c7f95))
* **comptes:** « Vérifier » pour Bitbucket, organisation Azure introuvable signalée ([fda33ee](https://github.com/MrBiggleux/gitsune/commit/fda33ee2a71f55faf3af556a138b95f058b64152))
* **comptes:** filtre des noms de dépôts par compte, pour le clone et les PR de l'organisation ([fda33ee](https://github.com/MrBiggleux/gitsune/commit/fda33ee2a71f55faf3af556a138b95f058b64152))
* **depot:** repérer et réparer les références cassées (objets absents de la copie) ([fda33ee](https://github.com/MrBiggleux/gitsune/commit/fda33ee2a71f55faf3af556a138b95f058b64152))
* **depots:** icône par dépôt, du catalogue ou SVG du dépôt (paramètres du dépôt › Apparence) ([ae9906a](https://github.com/MrBiggleux/gitsune/commit/ae9906a0e94ba2e57ed628af4751d34c932b5e07))
* **diff:** indexer, désindexer ou abandonner des lignes choisies d'un fichier ([fda33ee](https://github.com/MrBiggleux/gitsune/commit/fda33ee2a71f55faf3af556a138b95f058b64152))
* **diff:** recherche dans le diff d'un fichier et dans la revue de PR (Ctrl+F) ([fda33ee](https://github.com/MrBiggleux/gitsune/commit/fda33ee2a71f55faf3af556a138b95f058b64152))
* **git-flow:** terminer une feature, un bugfix, une release ou un hotfix depuis le menu d'une branche ([ae9906a](https://github.com/MrBiggleux/gitsune/commit/ae9906a0e94ba2e57ed628af4751d34c932b5e07))
* GitHub et Jira par le kit du Bestiaire, connexion par code GitHub ([9ccb2c9](https://github.com/MrBiggleux/gitsune/commit/9ccb2c9d3ea06db0753b7c2001b5df9e189c7f95))
* **historique:** blame, historique d'un fichier et d'une ligne, avec la PR d'origine ([fda33ee](https://github.com/MrBiggleux/gitsune/commit/fda33ee2a71f55faf3af556a138b95f058b64152))
* **ia:** afficher le compte GitHub utilisé par Copilot CLI ([fda33ee](https://github.com/MrBiggleux/gitsune/commit/fda33ee2a71f55faf3af556a138b95f058b64152))
* **ia:** fournisseur « compatible OpenAI » repris de Kodama ([36e18ba](https://github.com/MrBiggleux/gitsune/commit/36e18ba3078bc9ff2a732300986d63f0155e0fc8))
* **jira:** connecteur Jira facultatif, titre, statut et assigné des tickets cités dans les commits ([9ccb2c9](https://github.com/MrBiggleux/gitsune/commit/9ccb2c9d3ea06db0753b7c2001b5df9e189c7f95))
* **liens:** adresses électroniques cliquables dans les messages de commit ([fda33ee](https://github.com/MrBiggleux/gitsune/commit/fda33ee2a71f55faf3af556a138b95f058b64152))
* **liens:** liens profonds gitsune:// pour les autres applications de la suite ([9ccb2c9](https://github.com/MrBiggleux/gitsune/commit/9ccb2c9d3ea06db0753b7c2001b5df9e189c7f95))
* **menus:** paramètres du dépôt dans le menu d'un onglet, ajout d'un remote depuis le menu de la section Remotes ([ae9906a](https://github.com/MrBiggleux/gitsune/commit/ae9906a0e94ba2e57ed628af4751d34c932b5e07))
* **my-work:** tickets Jira assignés et pas encore terminés dans « Mon travail » ([9ccb2c9](https://github.com/MrBiggleux/gitsune/commit/9ccb2c9d3ea06db0753b7c2001b5df9e189c7f95))
* **onglets:** branche courante supprimée sur le serveur signalée dans l'onglet ([fda33ee](https://github.com/MrBiggleux/gitsune/commit/fda33ee2a71f55faf3af556a138b95f058b64152))
* **onglets:** onglets sur le côté, dans un panneau redimensionnable et réductible ([ae9906a](https://github.com/MrBiggleux/gitsune/commit/ae9906a0e94ba2e57ed628af4751d34c932b5e07))
* **prs:** panneau des pull requests de toute une organisation, filtrées par nom de dépôt ([fda33ee](https://github.com/MrBiggleux/gitsune/commit/fda33ee2a71f55faf3af556a138b95f058b64152))
* **publication:** publier une version soi-même pour le site du Bestiaire ([fda33ee](https://github.com/MrBiggleux/gitsune/commit/fda33ee2a71f55faf3af556a138b95f058b64152))
* **reglages:** exporter et importer les réglages pour changer de machine ([fda33ee](https://github.com/MrBiggleux/gitsune/commit/fda33ee2a71f55faf3af556a138b95f058b64152))
* **remotes:** push vers un remote choisi, fetch d'un seul remote et création de pull request ([ae9906a](https://github.com/MrBiggleux/gitsune/commit/ae9906a0e94ba2e57ed628af4751d34c932b5e07))
* **review:** arborescence des fichiers et options d'espaces dans la revue de PR ([fda33ee](https://github.com/MrBiggleux/gitsune/commit/fda33ee2a71f55faf3af556a138b95f058b64152))
* **review:** diff local des fichiers trop volumineux pour l'hébergeur ([fda33ee](https://github.com/MrBiggleux/gitsune/commit/fda33ee2a71f55faf3af556a138b95f058b64152))
* **review:** fichiers « vus » et séparateur redimensionnable dans la revue de PR ([fda33ee](https://github.com/MrBiggleux/gitsune/commit/fda33ee2a71f55faf3af556a138b95f058b64152))
* **review:** relire les pull requests dans Gitsune, avec l'aide de l'IA ([fda33ee](https://github.com/MrBiggleux/gitsune/commit/fda33ee2a71f55faf3af556a138b95f058b64152))
* **review:** revue côte à côte et retour à la ligne des longues lignes ([ae2c599](https://github.com/MrBiggleux/gitsune/commit/ae2c599524a054728742dda9d3550c303608281d))
* **review:** revue des merge requests GitLab et des pull requests Azure DevOps ([fda33ee](https://github.com/MrBiggleux/gitsune/commit/fda33ee2a71f55faf3af556a138b95f058b64152))
* **sources:** un dépôt commun ou un dépôt par type de ressource, dans les onglets Hooks et Skills ([fda33ee](https://github.com/MrBiggleux/gitsune/commit/fda33ee2a71f55faf3af556a138b95f058b64152))
* **stash:** changements d'un stash, fichiers non suivis compris, et ses actions ([fda33ee](https://github.com/MrBiggleux/gitsune/commit/fda33ee2a71f55faf3af556a138b95f058b64152))
* **worktrees:** lister, créer, ouvrir et supprimer les worktrees d'un dépôt ([fda33ee](https://github.com/MrBiggleux/gitsune/commit/fda33ee2a71f55faf3af556a138b95f058b64152))


### 🐛 Corrections

* **app:** préversions reconnues par les notes de version et les mises à jour ([fda33ee](https://github.com/MrBiggleux/gitsune/commit/fda33ee2a71f55faf3af556a138b95f058b64152))
* **comptes:** chaque remote s'identifie avec son propre compte ([fda33ee](https://github.com/MrBiggleux/gitsune/commit/fda33ee2a71f55faf3af556a138b95f058b64152))
* **comptes:** issues et pull requests avec le compte du remote principal ([fda33ee](https://github.com/MrBiggleux/gitsune/commit/fda33ee2a71f55faf3af556a138b95f058b64152))
* **depots:** accepter les dépôts auxquels Git fait déjà confiance ([fda33ee](https://github.com/MrBiggleux/gitsune/commit/fda33ee2a71f55faf3af556a138b95f058b64152))
* **diff:** défilement horizontal du diff et de la revue sans retour à la ligne, côte à côte compris ([9ccb2c9](https://github.com/MrBiggleux/gitsune/commit/9ccb2c9d3ea06db0753b7c2001b5df9e189c7f95))
* **diff:** Stage hunk, Discard et choix de lignes aussi avec « Ignorer les espaces » ([9ccb2c9](https://github.com/MrBiggleux/gitsune/commit/9ccb2c9d3ea06db0753b7c2001b5df9e189c7f95))
* **fetch:** auto-fetch jamais bloqué et remotes récupérés même si l'un échoue ([9ccb2c9](https://github.com/MrBiggleux/gitsune/commit/9ccb2c9d3ea06db0753b7c2001b5df9e189c7f95))
* **historique:** un dépôt avec une référence vers un objet absent s'ouvre quand même ([fda33ee](https://github.com/MrBiggleux/gitsune/commit/fda33ee2a71f55faf3af556a138b95f058b64152))
* **ia:** compte Copilot CLI 1.x reconnu après la connexion ([fda33ee](https://github.com/MrBiggleux/gitsune/commit/fda33ee2a71f55faf3af556a138b95f058b64152))
* **ia:** connexion de Copilot CLI par code plutôt que par le navigateur ([fda33ee](https://github.com/MrBiggleux/gitsune/commit/fda33ee2a71f55faf3af556a138b95f058b64152))
* **moteur:** abandon des fichiers dont seules les fins de ligne ou l'encodage ont changé ([ae2c599](https://github.com/MrBiggleux/gitsune/commit/ae2c599524a054728742dda9d3550c303608281d))
* **moteur:** refuser un pull ou un changement de branche qui écraserait des modifications locales ([fda33ee](https://github.com/MrBiggleux/gitsune/commit/fda33ee2a71f55faf3af556a138b95f058b64152))
* **onglets:** panneau des notifications à côté de sa cloche et groupes en pastilles avec les onglets sur le côté ([ae9906a](https://github.com/MrBiggleux/gitsune/commit/ae9906a0e94ba2e57ed628af4751d34c932b5e07))
* **securite:** jetons limités à HTTPS et à l'hôte du compte, écritures sans lien symbolique, import vérifié ([fda33ee](https://github.com/MrBiggleux/gitsune/commit/fda33ee2a71f55faf3af556a138b95f058b64152))
* **securite:** programmes lancés, redirections, chaîne de publication et sources automatiques ([fda33ee](https://github.com/MrBiggleux/gitsune/commit/fda33ee2a71f55faf3af556a138b95f058b64152))
* **signature:** signature SSH avec 1Password installé depuis le Microsoft Store ([ae2c599](https://github.com/MrBiggleux/gitsune/commit/ae2c599524a054728742dda9d3550c303608281d))
* **submodule:** rattacher un sous-module dont le dossier a perdu son lien .git ([#56](https://github.com/MrBiggleux/gitsune/issues/56)) ([7a63af1](https://github.com/MrBiggleux/gitsune/commit/7a63af121096d0ac68c19a0053468d88fcd2b97f))


### ⚡ Performances

* aperçu .gitignore, abandon de fichiers, sources, accueil, branches fusionnées et avatars ([ae2c599](https://github.com/MrBiggleux/gitsune/commit/ae2c599524a054728742dda9d3550c303608281d))
* **hebergeurs:** requêtes par PR bornées, mode léger, revue GitHub en parallèle, Bitbucket sans doublon ([ae2c599](https://github.com/MrBiggleux/gitsune/commit/ae2c599524a054728742dda9d3550c303608281d))
* **interface:** listes longues virtualisées, filtres différés et relectures sans rendu inutile ([fda33ee](https://github.com/MrBiggleux/gitsune/commit/fda33ee2a71f55faf3af556a138b95f058b64152))
* **interface:** longues listes montées par tranches, lignes en memo ([ae2c599](https://github.com/MrBiggleux/gitsune/commit/ae2c599524a054728742dda9d3550c303608281d))
* **interface:** sélecteurs étroits, graphe en memo et zone de message à part ([ae2c599](https://github.com/MrBiggleux/gitsune/commit/ae2c599524a054728742dda9d3550c303608281d))
* **moteur:** parcours d'historique bornés, résumés en parallèle et commandes hors du fil principal ([fda33ee](https://github.com/MrBiggleux/gitsune/commit/fda33ee2a71f55faf3af556a138b95f058b64152))
* **moteur:** tags lus d'un coup, détail d'un commit en cache et abandonné s'il est dépassé ([ae2c599](https://github.com/MrBiggleux/gitsune/commit/ae2c599524a054728742dda9d3550c303608281d))
* **projets:** glisser une carte sans redessiner ni remesurer les autres ([ae2c599](https://github.com/MrBiggleux/gitsune/commit/ae2c599524a054728742dda9d3550c303608281d))
* **surveillance:** ne relire que ce qui a changé, rechargements espacés et diff relu ([ae2c599](https://github.com/MrBiggleux/gitsune/commit/ae2c599524a054728742dda9d3550c303608281d))


### 📦 Build et dépendances

* Bump base64 ([#19](https://github.com/MrBiggleux/gitsune/issues/19)) ([78b0be2](https://github.com/MrBiggleux/gitsune/commit/78b0be2e1f02babc97564d904e9a3eba19a95fdd))

## [0.4.0](https://github.com/MrBiggleux/gitsune/compare/v0.3.0...v0.4.0) (2026-10-26)


### ✨ Nouveautés

* **agents:** vue Agents — tâches de l'agent cloud de Copilot et sessions Claude Code ([889502f](https://github.com/MrBiggleux/gitsune/commit/889502f36160317fa40db034aa5c2317516dfe2c))
* **app:** ouvrir des dépôts en glissant des dossiers sur la fenêtre ([889502f](https://github.com/MrBiggleux/gitsune/commit/889502f36160317fa40db034aa5c2317516dfe2c))
* **assist:** éditeur de skills, correcteur et interrupteur des fonctions IA ([889502f](https://github.com/MrBiggleux/gitsune/commit/889502f36160317fa40db034aa5c2317516dfe2c))
* **assist:** rédaction du message de commit par Claude ([889502f](https://github.com/MrBiggleux/gitsune/commit/889502f36160317fa40db034aa5c2317516dfe2c))
* **assist:** revue, explications, conflits et fournisseurs OpenAI, Gemini, Copilot ([889502f](https://github.com/MrBiggleux/gitsune/commit/889502f36160317fa40db034aa5c2317516dfe2c))
* **branches:** suppression de la branche distante ou du tag sur le serveur ([889502f](https://github.com/MrBiggleux/gitsune/commit/889502f36160317fa40db034aa5c2317516dfe2c))
* **conflicts:** outils de fusion externes et explication d'une branche par l'IA ([889502f](https://github.com/MrBiggleux/gitsune/commit/889502f36160317fa40db034aa5c2317516dfe2c))
* **hooks:** bibliothèque de modèles de hooks (tri des using C# et des projets .NET, référence de ticket, Conventional Commits, secrets…) ([889502f](https://github.com/MrBiggleux/gitsune/commit/889502f36160317fa40db034aa5c2317516dfe2c))
* **hooks:** rédaction des scripts de hooks avec l'IA ([889502f](https://github.com/MrBiggleux/gitsune/commit/889502f36160317fa40db034aa5c2317516dfe2c))
* **ia:** fonctions IA désactivées par défaut ([889502f](https://github.com/MrBiggleux/gitsune/commit/889502f36160317fa40db034aa5c2317516dfe2c))
* **ia:** fournisseur « Modèle local » (LM Studio, Ollama, Jan, llama.cpp) ([889502f](https://github.com/MrBiggleux/gitsune/commit/889502f36160317fa40db034aa5c2317516dfe2c))
* **issues:** créer un projet GitHub depuis Gitsune ([889502f](https://github.com/MrBiggleux/gitsune/commit/889502f36160317fa40db034aa5c2317516dfe2c))
* **menus:** sous-menu Étiquettes et menu des onglets sur l'accueil ([889502f](https://github.com/MrBiggleux/gitsune/commit/889502f36160317fa40db034aa5c2317516dfe2c))
* registre des dépôts et serveur MCP de Gitsune ([889502f](https://github.com/MrBiggleux/gitsune/commit/889502f36160317fa40db034aa5c2317516dfe2c))
* **ssh:** suppression d'une clé SSH depuis Réglages › Clés SSH ([889502f](https://github.com/MrBiggleux/gitsune/commit/889502f36160317fa40db034aa5c2317516dfe2c))
* **sync:** option « Fetch avec pull et push » ([889502f](https://github.com/MrBiggleux/gitsune/commit/889502f36160317fa40db034aa5c2317516dfe2c))
* **themes:** prise en charge des couleurs forcées (contraste de Windows) ([889502f](https://github.com/MrBiggleux/gitsune/commit/889502f36160317fa40db034aa5c2317516dfe2c))
* **themes:** thèmes à contraste élevé (sombre et clair) ([889502f](https://github.com/MrBiggleux/gitsune/commit/889502f36160317fa40db034aa5c2317516dfe2c))
* **ui:** compteurs à tirer et à pousser colorés, chiffres centrés dans les badges ([889502f](https://github.com/MrBiggleux/gitsune/commit/889502f36160317fa40db034aa5c2317516dfe2c))


### 🐛 Corrections

* **accueil:** nom donné à l'onglet d'un dépôt repris dans toutes les vues ([889502f](https://github.com/MrBiggleux/gitsune/commit/889502f36160317fa40db034aa5c2317516dfe2c))
* **details:** séparateur du panneau de détails stable et moins borné ([889502f](https://github.com/MrBiggleux/gitsune/commit/889502f36160317fa40db034aa5c2317516dfe2c))
* **onglets:** un dépôt ouvert ou cloné n'entre plus dans le groupe de l'onglet actif ([889502f](https://github.com/MrBiggleux/gitsune/commit/889502f36160317fa40db034aa5c2317516dfe2c))
* **ui:** succès des actions sans valeur de retour avec le moteur de démo ([889502f](https://github.com/MrBiggleux/gitsune/commit/889502f36160317fa40db034aa5c2317516dfe2c))

## [0.3.0](https://github.com/MrBiggleux/gitsune/compare/v0.2.0...v0.3.0) (2026-10-24)


### ✨ Nouveautés

* menu d'onglet enrichi, ouvrir chez l'hébergeur, signature macOS ; corrections SSH, fenêtre et terminal administrateur ([#25](https://github.com/MrBiggleux/gitsune/issues/25)) ([81bdbe5](https://github.com/MrBiggleux/gitsune/commit/81bdbe5db04e48280696dea2c81b3f4efb1fd011))
* règles communes, par espace et par dépôt (0.3.0) ([#21](https://github.com/MrBiggleux/gitsune/issues/21)) ([2a76fd3](https://github.com/MrBiggleux/gitsune/commit/2a76fd3f1936f14f4f34bf4719407ea271ba9cbe))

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
