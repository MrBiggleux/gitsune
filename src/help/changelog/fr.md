# Changelog (français)

<!--
  Traduction de CHANGELOG.md (écrit par release-please, en anglais) : mêmes versions, mêmes
  sections et mêmes éléments dans le même ordre (vérifié par src/lib/releaseNotes.test.ts).
  Une version pas encore traduite s'affiche en anglais. Ne jamais modifier CHANGELOG.md à la main.
-->

## 0.12.0

### ✨ Nouveautés

- **mises-a-jour:** téléchargement en arrière-plan et installation sur place, macOS et paquets Linux compris

### 🐛 Corrections

- **avatars:** le committer « GitHub » n'a plus l'avatar de l'auteur

### 📦 Build et dépendances

- **git:** paquets macOS et Linux allégés des copies de git

## 0.11.0

### ✨ Nouveautés

- **linux:** installateurs ARM64

### 🐛 Corrections

- **macos:** git-credential-manager démarre une fois l'application signée

## 0.10.0

### ✨ Nouveautés

- **mises-a-jour:** mises à jour de Gitsune depuis les releases GitHub
- **sources:** mises à jour automatiques réglables et onglets Hooks

### 📦 Build et dépendances

- **deps:** corrections de sécurité des dépendances
- **kit:** monter le sous-module du Bestiaire (licence MPL-2.0)
- passer la licence de MIT à GPL-3.0

## 0.9.0

### ✨ Nouveautés

- Jump List (Windows) et menu du Dock (macOS) avec dépôts récents, espaces de travail et tâches
- **remotes:** ajout depuis les dépôts des comptes, remote principal et pastille verte de l'hébergeur

### 🐛 Corrections

- **assistant:** icône seule dans le bouton du mode d'autorisation
- **assistant:** libellé des modes d'autorisation visible, aide dessous
- **moteur:** checkout et pull sûrs quand index.lock est pris

## 0.8.0

### ✨ Nouveautés

- **assistant:** mode d'autorisation (demander, accepter les modifications, tout autoriser)
- **commandes:** interpréteur choisi par script, automatique selon son type
- **commit:** co-auteur IA (Co-authored-by) choisi dans la zone de commit
- hooks avec le PATH de l'utilisateur, sous-menu Git Flow, nettoyage forcé
- masquer ou élever les commandes, explorateur de dépôt
- **rebase:** rebase interactif (réordonner, renommer, squash, fixup, supprimer)

### 🐛 Corrections

- **interface:** barre de défilement visible par-dessus une modale (WebKit)

## 0.7.1

### 🐛 Corrections

- **security:** alertes Dependabot paginées par curseur (kit), notes 0.7.1 traduites
- **signing:** signature SSH retrouvée quand le signeur ne l'écrit pas à côté du tampon
- **signing:** signature SSH retrouvée quand le signeur ne l'écrit pas à côté du tampon

### 📦 Build et dépendances

- **kit:** alertes Dependabot paginées par curseur (bestiaire[#29](https://github.com/MrBiggleux/gitsune/issues/29))

## 0.7.0

### ✨ Nouveautés

- **assistant:** règle du poste GITSUNE_AI, secrets masqués, dépôt tenu pendant un tour

### 📦 Build et dépendances

- **publication:** script de publication commun à toute la suite

## 0.6.0

### ✨ Nouveautés

- **appearance:** taille de l'interface en %, ou celle du système
- **assistant:** actions de fin de tâche et choix des skills par « / »
- **assistant:** panneau Assistant, GitHub Copilot CLI et Claude Code en local
- **deployments:** origine des éléments posés par une règle, pastille des changements en attente
- Git externe pour les transferts, comptes par sous-module, sélection multiple, conflits, skills des sous-dossiers, CI à la demande
- **mcp:** outils d'écriture confirmés dans Gitsune
- **readme:** README à l'ouverture d'un dépôt et après un clonage sous Windows, en-têtes Sécurité et README alignés
- **readme:** README rendu après un clonage, commandes exécutables après confirmation
- **repo:** panneau des détails en bas, avec le diff du fichier choisi (comme Fork)
- **repo:** une opération à la fois par dépôt, push de toute branche, nettoyage des branches, flèches et stash visibles
- **security:** ce que change la branche, dependency review, SARIF de la CI et marqueurs dans les diffs
- **security:** vue Sécurité, alertes GitHub Advanced Security et fichiers SARIF
- **settings:** éditeurs en pleine hauteur, poignée entre l'éditeur et la liste de .gitignore
- **skills:** skills globales ou par dépôt, ~/.agents/skills, sources qui suivent une branche
- **sources:** vue « Déploiements » par espace de travail
- **terminal:** autres terminaux, scripts de package.json et commandes personnalisées
- **terminal:** scripts des sous-dossiers et fichiers de script
- **toolbar:** état public de l'hébergeur (pastille et détail), flèches des petits boutons visibles
- **toolbar:** plus de chevauchement, Git Flow sous Branche, états Flow et LFS près de la branche
- **ui:** affichage allégé sans carte graphique ou en Bureau à distance, saisie fluide

### 🐛 Corrections

- **git-externe:** compte du dépôt pour les identifiants, moteur choisi pour tous les fetch
- **git-externe:** programme de saisie reconnu quand Git le lance (identifiants vides)
- **jira:** tickets Jira Cloud retrouvés derrière un proxy d'entreprise, option « réseau local » pour tout site
- **stash:** bouton Stash grisé expliqué, chaque demande de stash tracée au journal
- **stash:** contenu vérifié, rien d'effacé hors du stash, option pour conserver les modifications
- **tags:** suppression d'un tag distant et vérification du lease sous Windows (WinHTTP)
- **tags:** suppression d'un tag distant sous Windows (WinHTTP), notes de version 0.6.0 traduites

### ⚡ Performances

- **home:** résumés affichés aussitôt, fichiers modifiés comptés à part, index rafraîchi
- **stash:** fichiers non suivis exclus par défaut, et seulement si besoin avant une opération

### 📚 Documentation

- **aide:** notes de version 0.6.0 complètes en anglais et en serbe
- **aide:** notes de version 0.6.0 traduites en anglais et en serbe

## 0.5.0

### ✨ Nouveautés

- **accueil:** badge des relectures en attente et notification des nouvelles demandes
- **accueil:** vue « Mon travail », branches à pousser et pull requests de tous les comptes
- **aide:** notes de version dans la langue de l'interface
- **app:** mises à jour automatiques depuis le site Bestiaire et relecture des PR d'organisation dans Gitsune
- **azure:** connexion Microsoft Entra ID et compte Windows ; PR d'organisation GitLab et Azure DevOps
- **branches:** ouvrir une branche chez l'hébergeur depuis son menu
- **branches:** signaler les branches distantes déjà fusionnées
- **comparaison:** comparer deux branches, tags, commits ou stashs et extraire des fichiers pour un hotfix
- **comptes:** « Vérifier » pour Bitbucket, organisation Azure introuvable signalée
- **comptes:** filtre des noms de dépôts par compte, pour le clone et les PR de l'organisation
- **depot:** repérer et réparer les références cassées (objets absents de la copie)
- **depots:** icône par dépôt, du catalogue ou SVG du dépôt (paramètres du dépôt › Apparence)
- **diff:** indexer, désindexer ou abandonner des lignes choisies d'un fichier
- **diff:** recherche dans le diff d'un fichier et dans la revue de PR (Ctrl+F)
- **git-flow:** terminer une feature, un bugfix, une release ou un hotfix depuis le menu d'une branche
- GitHub et Jira par le kit du Bestiaire, connexion par code GitHub
- **historique:** blame, historique d'un fichier et d'une ligne, avec la PR d'origine
- **ia:** afficher le compte GitHub utilisé par Copilot CLI
- **ia:** fournisseur « compatible OpenAI » repris de Kodama
- **jira:** connecteur Jira facultatif, titre, statut et assigné des tickets cités dans les commits
- **liens:** adresses électroniques cliquables dans les messages de commit
- **liens:** liens profonds gitsune:// pour les autres applications de la suite
- **menus:** paramètres du dépôt dans le menu d'un onglet, ajout d'un remote depuis le menu de la section Remotes
- **my-work:** tickets Jira assignés et pas encore terminés dans « Mon travail »
- **onglets:** branche courante supprimée sur le serveur signalée dans l'onglet
- **onglets:** onglets sur le côté, dans un panneau redimensionnable et réductible
- **prs:** panneau des pull requests de toute une organisation, filtrées par nom de dépôt
- **publication:** publier une version soi-même pour le site du Bestiaire
- **reglages:** exporter et importer les réglages pour changer de machine
- **remotes:** push vers un remote choisi, fetch d'un seul remote et création de pull request
- **review:** arborescence des fichiers et options d'espaces dans la revue de PR
- **review:** diff local des fichiers trop volumineux pour l'hébergeur
- **review:** fichiers « vus » et séparateur redimensionnable dans la revue de PR
- **review:** relire les pull requests dans Gitsune, avec l'aide de l'IA
- **review:** revue côte à côte et retour à la ligne des longues lignes
- **review:** revue des merge requests GitLab et des pull requests Azure DevOps
- **sources:** un dépôt commun ou un dépôt par type de ressource, dans les onglets Hooks et Skills
- **stash:** changements d'un stash, fichiers non suivis compris, et ses actions
- **worktrees:** lister, créer, ouvrir et supprimer les worktrees d'un dépôt

### 🐛 Corrections

- **app:** préversions reconnues par les notes de version et les mises à jour
- **comptes:** chaque remote s'identifie avec son propre compte
- **comptes:** issues et pull requests avec le compte du remote principal
- **depots:** accepter les dépôts auxquels Git fait déjà confiance
- **diff:** défilement horizontal du diff et de la revue sans retour à la ligne, côte à côte compris
- **diff:** Stage hunk, Discard et choix de lignes aussi avec « Ignorer les espaces »
- **fetch:** auto-fetch jamais bloqué et remotes récupérés même si l'un échoue
- **historique:** un dépôt avec une référence vers un objet absent s'ouvre quand même
- **ia:** compte Copilot CLI 1.x reconnu après la connexion
- **ia:** connexion de Copilot CLI par code plutôt que par le navigateur
- **moteur:** abandon des fichiers dont seules les fins de ligne ou l'encodage ont changé
- **moteur:** refuser un pull ou un changement de branche qui écraserait des modifications locales
- **onglets:** panneau des notifications à côté de sa cloche et groupes en pastilles avec les onglets sur le côté
- **securite:** jetons limités à HTTPS et à l'hôte du compte, écritures sans lien symbolique, import vérifié
- **securite:** programmes lancés, redirections, chaîne de publication et sources automatiques
- **signature:** signature SSH avec 1Password installé depuis le Microsoft Store
- **submodule:** rattacher un sous-module dont le dossier a perdu son lien .git

### ⚡ Performances

- aperçu .gitignore, abandon de fichiers, sources, accueil, branches fusionnées et avatars
- **hebergeurs:** requêtes par PR bornées, mode léger, revue GitHub en parallèle, Bitbucket sans doublon
- **interface:** listes longues virtualisées, filtres différés et relectures sans rendu inutile
- **interface:** longues listes montées par tranches, lignes en memo
- **interface:** sélecteurs étroits, graphe en memo et zone de message à part
- **moteur:** parcours d'historique bornés, résumés en parallèle et commandes hors du fil principal
- **moteur:** tags lus d'un coup, détail d'un commit en cache et abandonné s'il est dépassé
- **projets:** glisser une carte sans redessiner ni remesurer les autres
- **surveillance:** ne relire que ce qui a changé, rechargements espacés et diff relu

### 📦 Build et dépendances

- Bump base64

## 0.4.0

### ✨ Nouveautés

- **agents:** vue Agents — tâches de l'agent cloud de Copilot et sessions Claude Code
- **app:** ouvrir des dépôts en glissant des dossiers sur la fenêtre
- **assist:** éditeur de skills, correcteur et interrupteur des fonctions IA
- **assist:** rédaction du message de commit par Claude
- **assist:** revue, explications, conflits et fournisseurs OpenAI, Gemini, Copilot
- **branches:** suppression de la branche distante ou du tag sur le serveur
- **conflicts:** outils de fusion externes et explication d'une branche par l'IA
- **hooks:** bibliothèque de modèles de hooks (tri des using C# et des projets .NET, référence de ticket, Conventional Commits, secrets…)
- **hooks:** rédaction des scripts de hooks avec l'IA
- **ia:** fonctions IA désactivées par défaut
- **ia:** fournisseur « Modèle local » (LM Studio, Ollama, Jan, llama.cpp)
- **issues:** créer un projet GitHub depuis Gitsune
- **menus:** sous-menu Étiquettes et menu des onglets sur l'accueil
- registre des dépôts et serveur MCP de Gitsune
- **ssh:** suppression d'une clé SSH depuis Réglages › Clés SSH
- **sync:** option « Fetch avec pull et push »
- **themes:** prise en charge des couleurs forcées (contraste de Windows)
- **themes:** thèmes à contraste élevé (sombre et clair)
- **ui:** compteurs à tirer et à pousser colorés, chiffres centrés dans les badges

### 🐛 Corrections

- **accueil:** nom donné à l'onglet d'un dépôt repris dans toutes les vues
- **details:** séparateur du panneau de détails stable et moins borné
- **onglets:** un dépôt ouvert ou cloné n'entre plus dans le groupe de l'onglet actif
- **ui:** succès des actions sans valeur de retour avec le moteur de démo

## 0.3.0

### ✨ Nouveautés

- menu d'onglet enrichi, ouvrir chez l'hébergeur, signature macOS ; corrections SSH, fenêtre et terminal administrateur
- règles communes, par espace et par dépôt (0.3.0)

## 0.2.0

### ✨ Nouveautés

- **moteur:** moteur Git embarqué (libgit2), rien d’autre à installer sous Windows, macOS et Linux
- **onglets:** onglets et groupes d’onglets (nom, couleur, repli), renommage et réordonnancement au pointeur ou au clavier
- **accueil:** dépôts récents et épinglés, statistiques, carte d’activité et espaces de travail
- **palette:** palette de commandes et ouverture rapide des dépôts connus
- **graphe:** graphe des commits coloré par branche et virtualisé, avec recherche, avatars et portée par branche
- **graphe:** colonne Issues et références de tickets cliquables dans l’historique
- **diff:** diff unifié ou côte à côte, coloration syntaxique, symboles invisibles, arborescence des fichiers et avant/après des médias
- **commit:** stage par fichier ou par bloc, amend, commit puis push et branche ciblée affichée dans la zone de commit
- **commit:** Conventional Commits, correcteur orthographique, modèle de message et signature des commits (OpenPGP, SSH, X.509)
- **branches:** branches, tags et stashes ; merge, rebase, cherry-pick, revert et reset depuis les menus
- **branches:** branche suivie modifiable, alerte quand elle est supprimée et détection des fusions par squash ou par rebase
- **conflits:** assistant de résolution conflit par conflit (la nôtre, la leur, les deux, l’origine)
- **comptes:** comptes GitHub, Azure DevOps, GitLab et Bitbucket, jetons dans le trousseau du système et clés SSH
- **pr:** pull requests avec relectures, vérifications (CI) et piles de PR
- **issues:** issues et tableaux GitHub, GitLab, Azure Boards et Bitbucket
- **dépôt:** paramètres du dépôt : branches protégées et masquées, stratégie de pull, récupération automatique et messages
- **git-flow:** Git Flow, compatible avec git flow
- **lfs:** Git LFS, éditeurs .gitignore et .gitattributes
- **hooks:** hooks des opérations de Gitsune, activables un par un, et hooks globaux
- **sources:** sources partagées de hooks, de skills et d’instructions pour toute l’équipe
- **ia:** page « Assistants IA » : instructions, skills et prompts de Claude, Copilot, Codex, Cursor…
- **clone:** liens « Ouvrir avec… » des hébergeurs et URL du presse-papier
- **terminal:** terminal dans le dépôt, en administrateur sous Windows
- **notifications:** centre de notifications et journal des erreurs en fichiers
- **aide:** aide intégrée et notes de version affichées après une mise à jour
- **interface:** thèmes clairs et sombres, panneaux redimensionnables, interface en français, anglais et serbe

### 🐛 Corrections

- **réseau:** identification HTTPS directe (WinHTTP) et nouvelle tentative après un transfert interrompu

### ⚡ Performances

- historique incrémental et paginé, cache du statut et vues chargées à la demande
