# Changelog

## [0.12.0](https://github.com/MrBiggleux/gitsune/compare/v0.11.0...v0.12.0) (2026-12-18)


### ✨ Nouveautés

* **mises-a-jour:** téléchargement en arrière-plan et installation sur place, macOS et paquets Linux compris ([#142](https://github.com/MrBiggleux/gitsune/issues/142)) ([c03e624](https://github.com/MrBiggleux/gitsune/commit/c03e624455843a9bccfa30f1de7a2ef9cfa68ef4))


### 🐛 Corrections

* **avatars:** le committer « GitHub » n'a plus l'avatar de l'auteur ([#143](https://github.com/MrBiggleux/gitsune/issues/143)) ([0c86d3c](https://github.com/MrBiggleux/gitsune/commit/0c86d3c4329e73aa1093417cb24f821e04485192))


### 📦 Build et dépendances

* **git:** paquets macOS et Linux allégés des copies de git ([#141](https://github.com/MrBiggleux/gitsune/issues/141)) ([52a39c3](https://github.com/MrBiggleux/gitsune/commit/52a39c367634d13ce0fd516de790d5b81ac9f581))

## [0.11.0](https://github.com/MrBiggleux/gitsune/compare/v0.10.0...v0.11.0) (2026-12-18)


### ✨ Nouveautés

* **linux:** installateurs ARM64 ([#139](https://github.com/MrBiggleux/gitsune/issues/139)) ([d5ffc0c](https://github.com/MrBiggleux/gitsune/commit/d5ffc0c465a15f44db9919b76a0cdc868fb82068))


### 🐛 Corrections

* **macos:** git-credential-manager démarre une fois l'application signée ([#136](https://github.com/MrBiggleux/gitsune/issues/136)) ([def6ea1](https://github.com/MrBiggleux/gitsune/commit/def6ea16c1c05c04d5a0f94f50ee33061859e5c4))

## [0.10.0](https://github.com/MrBiggleux/gitsune/compare/v0.9.0...v0.10.0) (2026-12-18)


### ✨ Nouveautés

* **mises-a-jour:** mises à jour de Gitsune depuis les releases GitHub ([#127](https://github.com/MrBiggleux/gitsune/issues/127)) ([805f454](https://github.com/MrBiggleux/gitsune/commit/805f454a4ae9a04a8fa8818c6ea630084fbf6106))
* **sources:** mises à jour automatiques réglables et onglets Hooks ([#119](https://github.com/MrBiggleux/gitsune/issues/119)) ([7bf6ac4](https://github.com/MrBiggleux/gitsune/commit/7bf6ac42a92341f1806270049af7732f6d0f7862))


### 📦 Build et dépendances

* **deps:** corrections de sécurité des dépendances ([#126](https://github.com/MrBiggleux/gitsune/issues/126)) ([b96b1b7](https://github.com/MrBiggleux/gitsune/commit/b96b1b757cafab7645fd732328f5bb0d55d0acc4))
* **kit:** monter le sous-module du Bestiaire (licence MPL-2.0) ([#130](https://github.com/MrBiggleux/gitsune/issues/130)) ([4203875](https://github.com/MrBiggleux/gitsune/commit/420387585ca5d0d3af34e75c6bf619ccb98e4d60))
* passer la licence de MIT à GPL-3.0 ([#124](https://github.com/MrBiggleux/gitsune/issues/124)) ([5f130bb](https://github.com/MrBiggleux/gitsune/commit/5f130bba7dbd976606db9eb67bb39c0f329d9843))

## [0.9.0](https://github.com/MrBiggleux/gitsune/compare/v0.8.0...v0.9.0) (2026-12-11)


### ✨ Nouveautés

* Jump List (Windows) et menu du Dock (macOS) avec dépôts récents, espaces de travail et tâches ([#113](https://github.com/MrBiggleux/gitsune/issues/113)) ([c4bb75e](https://github.com/MrBiggleux/gitsune/commit/c4bb75e41afe0ccb5f057e567c0f565f123ad544))
* **remotes:** ajout depuis les dépôts des comptes, remote principal et pastille verte de l'hébergeur ([#114](https://github.com/MrBiggleux/gitsune/issues/114)) ([f5aa46c](https://github.com/MrBiggleux/gitsune/commit/f5aa46cbc8300f5715920761660ded13bdcb0202))


### 🐛 Corrections

* **assistant:** icône seule dans le bouton du mode d'autorisation ([#116](https://github.com/MrBiggleux/gitsune/issues/116)) ([8e5983a](https://github.com/MrBiggleux/gitsune/commit/8e5983ad1961fc4995ae32f1cdc53c547a20e994))
* **assistant:** libellé des modes d'autorisation visible, aide dessous ([#115](https://github.com/MrBiggleux/gitsune/issues/115)) ([244cdb0](https://github.com/MrBiggleux/gitsune/commit/244cdb0abce9ebce5fc5673a8348f8b639b5ac28))
* **moteur:** checkout et pull sûrs quand index.lock est pris ([#111](https://github.com/MrBiggleux/gitsune/issues/111)) ([7fd2f5f](https://github.com/MrBiggleux/gitsune/commit/7fd2f5f1137ded728252a2a2e5d554c3f646dee4))

## [0.8.0](https://github.com/MrBiggleux/gitsune/compare/v0.7.1...v0.8.0) (2026-12-02)


### ✨ Nouveautés

* **assistant:** mode d'autorisation (demander, accepter les modifications, tout autoriser) ([#109](https://github.com/MrBiggleux/gitsune/issues/109)) ([a3c28e7](https://github.com/MrBiggleux/gitsune/commit/a3c28e7fe8a25774761aa4a5f53579a924510985))
* **commandes:** interpréteur choisi par script, automatique selon son type ([#107](https://github.com/MrBiggleux/gitsune/issues/107)) ([ce78d67](https://github.com/MrBiggleux/gitsune/commit/ce78d67e5deee4ba84338abebe86ada820b8c6c5))
* **commit:** co-auteur IA (Co-authored-by) choisi dans la zone de commit ([#105](https://github.com/MrBiggleux/gitsune/issues/105)) ([8e45a42](https://github.com/MrBiggleux/gitsune/commit/8e45a4254b5ab34f9e8a2b2cc5f315a64ee75492))
* hooks avec le PATH de l'utilisateur, sous-menu Git Flow, nettoyage forcé ([#104](https://github.com/MrBiggleux/gitsune/issues/104)) ([a62760c](https://github.com/MrBiggleux/gitsune/commit/a62760c3c44738a1c2202ea95a6cb8568a89cc02))
* masquer ou élever les commandes, explorateur de dépôt ([#101](https://github.com/MrBiggleux/gitsune/issues/101)) ([8bea557](https://github.com/MrBiggleux/gitsune/commit/8bea55732173d73abcb5138d3b8e1ffe5738a4d6))
* **rebase:** rebase interactif (réordonner, renommer, squash, fixup, supprimer) ([#103](https://github.com/MrBiggleux/gitsune/issues/103)) ([756e4ef](https://github.com/MrBiggleux/gitsune/commit/756e4ef2c5a7726cc38881074d40e2eb2bf35efe))


### 🐛 Corrections

* **interface:** barre de défilement visible par-dessus une modale (WebKit) ([#106](https://github.com/MrBiggleux/gitsune/issues/106)) ([5d4b316](https://github.com/MrBiggleux/gitsune/commit/5d4b31663504b3d0d861eaaf25473cf56aaddfff))

## [0.7.1](https://github.com/MrBiggleux/gitsune/compare/v0.7.0...v0.7.1) (2026-11-27)


### 🐛 Corrections

* **security:** alertes Dependabot paginées par curseur (kit), notes 0.7.1 traduites ([6411192](https://github.com/MrBiggleux/gitsune/commit/6411192cf359855e1962db37263162a32870a6e9))
* **signing:** signature SSH retrouvée quand le signeur ne l'écrit pas à côté du tampon ([01b1516](https://github.com/MrBiggleux/gitsune/commit/01b1516a776a5bfc3363c2ce118de8d3aa95a08f))
* **signing:** signature SSH retrouvée quand le signeur ne l'écrit pas à côté du tampon ([21151ad](https://github.com/MrBiggleux/gitsune/commit/21151adfb99aa3c91740520da008b57e543f1b08))


### 📦 Build et dépendances

* **kit:** alertes Dependabot paginées par curseur (bestiaire[#29](https://github.com/MrBiggleux/gitsune/issues/29)) ([3d87793](https://github.com/MrBiggleux/gitsune/commit/3d87793c91565d54ce943b2e77d33415b74d69d2))

## [0.7.0](https://github.com/MrBiggleux/gitsune/compare/v0.6.0...v0.7.0) (2026-11-27)


### ✨ Nouveautés

* **assistant:** règle du poste GITSUNE_AI, secrets masqués, dépôt tenu pendant un tour ([#92](https://github.com/MrBiggleux/gitsune/issues/92)) ([acfdd5b](https://github.com/MrBiggleux/gitsune/commit/acfdd5bd5ae5e37aa6652839bee54b1516074ac4))


### 📦 Build et dépendances

* **publication:** script de publication commun à toute la suite ([#95](https://github.com/MrBiggleux/gitsune/issues/95)) ([7ec159b](https://github.com/MrBiggleux/gitsune/commit/7ec159b501e6f685ffaf5cdc2e1c8e75be22b69d))

## [0.6.0](https://github.com/MrBiggleux/gitsune/compare/v0.5.0...v0.6.0) (2026-11-25)


### ✨ Nouveautés

* **appearance:** taille de l'interface en %, ou celle du système ([#68](https://github.com/MrBiggleux/gitsune/issues/68)) ([690f2ca](https://github.com/MrBiggleux/gitsune/commit/690f2ca7ffb5bdd6a997c33f6a83bb7a243de089))
* **assistant:** actions de fin de tâche et choix des skills par « / » ([#88](https://github.com/MrBiggleux/gitsune/issues/88)) ([743f616](https://github.com/MrBiggleux/gitsune/commit/743f616abef320c6e726eed17ece2ae3843d94cc))
* **assistant:** panneau Assistant, GitHub Copilot CLI et Claude Code en local ([#87](https://github.com/MrBiggleux/gitsune/issues/87)) ([679f431](https://github.com/MrBiggleux/gitsune/commit/679f4319442c8bb260751045646cb26ea330a68f))
* **deployments:** origine des éléments posés par une règle, pastille des changements en attente ([#65](https://github.com/MrBiggleux/gitsune/issues/65)) ([ce72f8b](https://github.com/MrBiggleux/gitsune/commit/ce72f8bf47f889e22b89e8f893f44a680160925e))
* Git externe pour les transferts, comptes par sous-module, sélection multiple, conflits, skills des sous-dossiers, CI à la demande ([#60](https://github.com/MrBiggleux/gitsune/issues/60)) ([7fafcd0](https://github.com/MrBiggleux/gitsune/commit/7fafcd0b6e1ab2c8a633b6360939ee82696bb35b))
* **mcp:** outils d'écriture confirmés dans Gitsune ([#89](https://github.com/MrBiggleux/gitsune/issues/89)) ([bd852dd](https://github.com/MrBiggleux/gitsune/commit/bd852dd485d07bddb915cee494f3590304b7d37a))
* **readme:** README à l'ouverture d'un dépôt et après un clonage sous Windows, en-têtes Sécurité et README alignés ([#86](https://github.com/MrBiggleux/gitsune/issues/86)) ([b9bb44f](https://github.com/MrBiggleux/gitsune/commit/b9bb44fccad9cc0bd9d199baa22c11dc533ddec0))
* **readme:** README rendu après un clonage, commandes exécutables après confirmation ([#85](https://github.com/MrBiggleux/gitsune/issues/85)) ([f022ebe](https://github.com/MrBiggleux/gitsune/commit/f022ebefd4cf8962347510748189e28c9d08e87f))
* **repo:** panneau des détails en bas, avec le diff du fichier choisi (comme Fork) ([#76](https://github.com/MrBiggleux/gitsune/issues/76)) ([ec76e42](https://github.com/MrBiggleux/gitsune/commit/ec76e425b63f4644deb843f073b4a2df55743a42))
* **repo:** une opération à la fois par dépôt, push de toute branche, nettoyage des branches, flèches et stash visibles ([#81](https://github.com/MrBiggleux/gitsune/issues/81)) ([a41c62e](https://github.com/MrBiggleux/gitsune/commit/a41c62eae7c7396f8ff41d25cac70ea2a3e37089))
* **security:** ce que change la branche, dependency review, SARIF de la CI et marqueurs dans les diffs ([#80](https://github.com/MrBiggleux/gitsune/issues/80)) ([aa87a3d](https://github.com/MrBiggleux/gitsune/commit/aa87a3d4ccb22a9a8a418986f891acf3883271c8))
* **security:** vue Sécurité, alertes GitHub Advanced Security et fichiers SARIF ([#79](https://github.com/MrBiggleux/gitsune/issues/79)) ([6aace2f](https://github.com/MrBiggleux/gitsune/commit/6aace2f8ac1d1e01a2e82e7ff6efc24d4fdff647))
* **settings:** éditeurs en pleine hauteur, poignée entre l'éditeur et la liste de .gitignore ([#69](https://github.com/MrBiggleux/gitsune/issues/69)) ([38d7776](https://github.com/MrBiggleux/gitsune/commit/38d7776c5945d7695c79a8106f49da98b32b8a0e))
* **skills:** skills globales ou par dépôt, ~/.agents/skills, sources qui suivent une branche ([#67](https://github.com/MrBiggleux/gitsune/issues/67)) ([70d9a2e](https://github.com/MrBiggleux/gitsune/commit/70d9a2e1d6d99302ca3d3e8cb3c1d9567ad35eb8))
* **sources:** vue « Déploiements » par espace de travail ([3af5754](https://github.com/MrBiggleux/gitsune/commit/3af575465b55eb4ee45c4c3cf9a2a9385ace3f36))
* **terminal:** autres terminaux, scripts de package.json et commandes personnalisées ([#70](https://github.com/MrBiggleux/gitsune/issues/70)) ([78326ae](https://github.com/MrBiggleux/gitsune/commit/78326aed8f980f2a2ccb4a55bddd6bb969026fc0))
* **terminal:** scripts des sous-dossiers et fichiers de script ([#73](https://github.com/MrBiggleux/gitsune/issues/73)) ([c573c9f](https://github.com/MrBiggleux/gitsune/commit/c573c9ff41f61811a708fc17309284788fbe2f10))
* **toolbar:** état public de l'hébergeur (pastille et détail), flèches des petits boutons visibles ([#84](https://github.com/MrBiggleux/gitsune/issues/84)) ([257d4ea](https://github.com/MrBiggleux/gitsune/commit/257d4ea5a3f0f01ba95e0b9007c2dfc1932c9968))
* **toolbar:** plus de chevauchement, Git Flow sous Branche, états Flow et LFS près de la branche ([#78](https://github.com/MrBiggleux/gitsune/issues/78)) ([a9560e5](https://github.com/MrBiggleux/gitsune/commit/a9560e54ad21b595b4b807458e7b49ae217ac0c9))
* **ui:** affichage allégé sans carte graphique ou en Bureau à distance, saisie fluide ([#62](https://github.com/MrBiggleux/gitsune/issues/62)) ([45a077a](https://github.com/MrBiggleux/gitsune/commit/45a077a38b99707a2013a2b4d6a7c170da1b6613))


### 🐛 Corrections

* **git-externe:** compte du dépôt pour les identifiants, moteur choisi pour tous les fetch ([#71](https://github.com/MrBiggleux/gitsune/issues/71)) ([a7e1389](https://github.com/MrBiggleux/gitsune/commit/a7e138919ad461b8627c76ec6a458500bc7f7c71))
* **git-externe:** programme de saisie reconnu quand Git le lance (identifiants vides) ([#72](https://github.com/MrBiggleux/gitsune/issues/72)) ([0f391b9](https://github.com/MrBiggleux/gitsune/commit/0f391b97634af8f14b14e99112ba5395ff74ee39))
* **jira:** tickets Jira Cloud retrouvés derrière un proxy d'entreprise, option « réseau local » pour tout site ([#58](https://github.com/MrBiggleux/gitsune/issues/58)) ([3a9b17e](https://github.com/MrBiggleux/gitsune/commit/3a9b17e1af19d08d476c33bff08fd7d9ac5c3c01))
* **stash:** bouton Stash grisé expliqué, chaque demande de stash tracée au journal ([#82](https://github.com/MrBiggleux/gitsune/issues/82)) ([474b738](https://github.com/MrBiggleux/gitsune/commit/474b738c45f87275cf835aeb936c689814cd661b))
* **stash:** contenu vérifié, rien d'effacé hors du stash, option pour conserver les modifications ([#75](https://github.com/MrBiggleux/gitsune/issues/75)) ([bad00ec](https://github.com/MrBiggleux/gitsune/commit/bad00ecfce308810772c6d084c07632d9e0645ae))
* **tags:** suppression d'un tag distant et vérification du lease sous Windows (WinHTTP) ([880e70b](https://github.com/MrBiggleux/gitsune/commit/880e70bd93b75807219102e23c2fe0b38915291e))
* **tags:** suppression d'un tag distant sous Windows (WinHTTP), notes de version 0.6.0 traduites ([#63](https://github.com/MrBiggleux/gitsune/issues/63)) ([9cdb825](https://github.com/MrBiggleux/gitsune/commit/9cdb8256aaf505ea757ef63d20d109bcec9df442))


### ⚡ Performances

* **home:** résumés affichés aussitôt, fichiers modifiés comptés à part, index rafraîchi ([#74](https://github.com/MrBiggleux/gitsune/issues/74)) ([a13c7c7](https://github.com/MrBiggleux/gitsune/commit/a13c7c7175549886ec22d987aa621c147dd3e4e7))
* **stash:** fichiers non suivis exclus par défaut, et seulement si besoin avant une opération ([#83](https://github.com/MrBiggleux/gitsune/issues/83)) ([39de5e4](https://github.com/MrBiggleux/gitsune/commit/39de5e4744e83858842d54c6b58ff5fe7ccd6090))


### 📚 Documentation

* **aide:** notes de version 0.6.0 complètes en anglais et en serbe ([#90](https://github.com/MrBiggleux/gitsune/issues/90)) ([eb53a70](https://github.com/MrBiggleux/gitsune/commit/eb53a70100aff0f49eccd3d4de04ccaae830ff95))
* **aide:** notes de version 0.6.0 traduites en anglais et en serbe ([bccc321](https://github.com/MrBiggleux/gitsune/commit/bccc3219ff507a1cbf73d651d24bbb1b2395626b))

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
