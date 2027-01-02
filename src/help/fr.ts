import type { HelpContent } from './types';

/** Aide en français (langue de référence). */
export const fr: HelpContent = {
  title: 'Aide',
  search: 'Rechercher dans l’aide…',
  noResults: 'Aucun sujet ne correspond.',
  groups: {
    use: 'Utiliser Gitsune',
    collaborate: 'Travailler en équipe',
    configure: 'Configurer',
    reference: 'Repères',
  },
  copy: 'Copier',
  copied: 'Copié',
  shortcuts: {
    head: ['Action', 'Raccourci'],
    extra: [
      ['Compléter le type Conventional Commits du résumé', 'Tab'],
      ['Checkout d’une branche, apply d’un stash (barre latérale)', 'double-clic'],
      ['Menu d’une branche, d’un commit, d’un fichier ou d’un onglet', 'clic droit'],
      [
        'Autres terminaux, en administrateur (Windows)',
        'flèche ou clic droit sur le bouton Terminal',
      ],
      ['Fermer une fenêtre, l’aide, un menu ou la palette', 'Échap'],
    ],
  },
  topics: {
    start: {
      title: 'Premiers pas',
      summary: 'Ouvrir ou cloner un dépôt, se repérer dans l’accueil, les onglets et la palette.',
      keywords:
        'ouvrir cloner créer init dépôt accueil récents épinglés onglet groupe espace de travail palette ouverture rapide étiquette',
      blocks: [
        {
          type: 'p',
          text: 'Gitsune est un client Git de bureau : chaque dépôt s’ouvre dans un **onglet** avec son graphe, ses branches et ses modifications. Le moteur Git (libgit2) est embarqué : rien d’autre à installer.',
        },
        {
          type: 'steps',
          items: [
            '**Ouvrir** un dépôt existant ({key:open}), en **cloner** un ({key:clone}) ou en **créer** un nouveau depuis le bouton **+** de la barre d’onglets. Ou **glissez** un ou plusieurs dossiers sur la fenêtre : un onglet par dépôt ; un dossier qui n’en est pas un peut en devenir un.',
            'Au clonage, l’onglet **Mes dépôts** liste les dépôts de vos comptes (voir [Comptes et hébergeurs](#accounts)) ; une URL copiée est reprise du presse-papier.',
            '**README** : un dépôt ouvert dans un nouvel onglet (clonage, dossier, récents, palette…) s’affiche sur son README, rendu comme chez l’hébergeur (titres, images, badges, tableaux ; réglage « Afficher le README à l’ouverture d’un dépôt », Réglages › Git), et à tout moment par la palette ou le menu d’un onglet (« Afficher le README »). Les liens vers d’autres Markdown du dépôt s’y ouvrent aussi. Un bloc de commandes (bash, PowerShell, cmd…) a un bouton **Copier** et un bouton **Exécuter** : la commande, modifiable (les valeurs à compléter comme `<votre-jeton>` sont signalées), part dans le terminal choisi, à la racine du dépôt, après une confirmation du système qui en montre le texte exact. Elle vient du dépôt : ne l’acceptez que si vous la comprenez.',
            'Travaillez dans le dépôt : [graphe](#graph) au centre, branches à gauche ({key:sidebar}), détails et [modifications en cours](#changes) à droite ({key:details}, {key:changes}). Quand la place manque, la barre d’outils masque d’abord ses libellés, puis range les commandes les moins courantes (statistiques, agents, issues, pull requests, Pop, Stash, puis dossier, terminal et commandes) dans son menu **⋯**. Avec **Réglages › Apparence › Panneau des détails › En bas**, comme dans Fork, les détails passent sous le graphe, sur toute la largeur : fichiers à gauche, **diff du fichier choisi à côté** (le graphe reste visible ; Échap ferme le diff), et pour les modifications en cours la zone de commit à droite. Hauteur et colonnes se règlent en glissant leurs séparateurs ; une fenêtre trop basse les remet à droite.',
          ],
        },
        { type: 'h', text: 'Accueil' },
        {
          type: 'list',
          items: [
            '**Dépôts récents et épinglés** : branche, fichiers modifiés, commits en avance ou en retard, dernier commit.',
            '**Espaces de travail** : ajoutez le dossier où vous rangez vos dépôts ; Gitsune les trouve et les affiche selon leur arborescence (aussi dans la palette).',
            'Un dépôt illisible l’indique : **Dossier introuvable**, **Accès refusé** (le répertoire d’un autre utilisateur, sur un serveur partagé) ou **Appartient à un autre utilisateur** (Git le refuse ; ouvrez-le pour lui faire confiance). Sous Windows, un dossier créé en administrateur appartient au groupe Administrateurs : Git ne l’accepte hors session administrateur que s’il figure dans `safe.directory` ; une entrée que Git reconnaît mais que le moteur embarqué ignore (autre casse, `dossier/*`) est recopiée sous sa forme exacte, sans rien demander.',
            '**Statistiques** : commits sur 7 et 30 jours, série de jours, carte d’activité. Vos adresses se règlent dans Réglages › Statistiques.',
            'Revenir à l’accueil : {key:home}.',
          ],
        },
        { type: 'h', text: 'Onglets et groupes' },
        {
          type: 'list',
          items: [
            '**Ouverture rapide** d’un dépôt connu : {key:quickOpen} ; onglet suivant : {key:next} ; n-ième onglet : {key:goto} ; fermer : {key:close}.',
            '**Clic droit** sur un onglet : le renommer, le placer dans un **groupe** (nom, couleur, repli), lui donner une **étiquette** (Perso, Travail…).',
            'Réordonner : glisser-déposer, ou {key:moveTab}.',
            'Les badges d’un onglet signalent les commits à puller ou à pusher, les fichiers modifiés et les conflits, même en arrière-plan. **Clic droit sur un onglet** : fetch, pull et push de son dépôt (même s’il n’est pas affiché), ouvrir sur GitHub, le dossier ou un terminal, groupe et étiquettes (sous-menus). Le même menu, sans les commandes réservées à un dépôt ouvert, s’obtient par clic droit sur un dépôt de l’accueil (récents, espaces de travail). Le nom de la branche peut être masqué pour alléger la barre (clic droit sur la barre d’onglets, ou Réglages › Apparence) : il reste dans l’infobulle.',
            '**Onglets sur le côté** (Réglages › Apparence, ou clic droit sur la barre d’onglets) : un panneau vertical à gauche, comme dans un navigateur, avec la recherche, l’accueil, les onglets et leurs groupes. Sa largeur se règle en tirant son bord ; le bouton en haut le réduit aux initiales des dépôts (un point signale ce qui attend : pull, push, modifications).',
            '**Icône d’un dépôt** : paramètres du dépôt › **Apparence** (aussi depuis le clic droit sur un onglet › « Paramètres du dépôt… ») : une icône du catalogue et sa couleur, ou un **SVG du dépôt** (logo du projet, choisi parmi les fichiers suivis), montrés dans l’onglet, l’accueil et l’ouverture rapide ; avec les onglets sur le côté réduits, elle remplace l’initiale. Le nom de l’onglet s’y change aussi. Les groupes y deviennent des pastilles de couleur, leur nom en infobulle.',
          ],
        },
        {
          type: 'tip',
          text: 'La **palette de commandes** ({key:palette}) trouve tout : actions du dépôt, branches, onglets, dépôts récents, espaces de travail et comptes. Tapez quelques lettres, même dans le désordre.',
        },
      ],
    },
    graph: {
      title: 'Graphe et historique',
      summary: 'Lire l’historique, chercher un commit, filtrer les branches et voir un diff.',
      keywords:
        'graphe historique commit recherche sha auteur portée branche courante masquées issues colonne diff côte à côte unifié cherry-pick revert reset statistiques explorateur arborescence fichiers parcourir révision rebase interactif réordonner squash fixup reword renommer supprimer drop fusionner commits orig_head',
      blocks: [
        {
          type: 'p',
          text: 'Le graphe montre les commits de toutes les branches, colorés par branche, avec les étiquettes des branches (locale et distante réunies), des tags et des stashes. Il est chargé par pages : même un dépôt de dizaines de milliers de commits reste fluide.',
        },
        {
          type: 'list',
          items: [
            '**Rechercher** par message, auteur ou SHA dans le champ du graphe : {key:searchNext} pour passer d’un résultat à l’autre.',
            '**Portée** : toutes les branches, la branche courante seule, les branches locales ou distantes. Clic droit sur une branche : « Afficher seulement cette branche ».',
            '**Branches masquées** (`dependabot/*`…) : réglées dans les [paramètres du dépôt](#repoSettings) ; un bouton de la barre latérale les montre le temps d’un coup d’œil.',
            '**Colonne Issues** : les issues citées par chaque commit (`#12`, `AB#123`…), avec leur titre et leur état. Elle s’active dans Réglages › Apparence.',
          ],
        },
        { type: 'h', text: 'Un commit' },
        {
          type: 'list',
          items: [
            '**Sélectionnez** un commit : message, auteur, parents, badge « Signé » et fichiers modifiés s’affichent à droite. La description est rendue en **Markdown** (listes, `code`, liens…) ; un clic sur une adresse écrit à l’auteur (ou ouvre son profil GitHub pour une adresse « noreply »). Glissez le séparateur sous le message pour partager la place avec la liste des fichiers.',
            '**Cliquez un fichier** pour voir son diff, unifié ou côte à côte, avec coloration syntaxique, lignes de contexte, symboles invisibles et **retour à la ligne** des longues lignes (sinon, la vue défile horizontalement : Maj + molette). {key:diffChange} : modification suivante ; {key:diffFile} : fichier suivant ; {key:diffBack} : retour au graphe. {key:find} : **rechercher dans le diff**, toutes les lignes comprises (pas seulement celles affichées) ; {key:findNext} ou Entrée / Maj+Entrée pour passer d’un résultat à l’autre, « Aa » pour respecter la casse, Échap pour fermer.',
            '**Clic droit** sur un commit : checkout, nouvelle branche ou tag ici, cherry-pick, merge, rebase, revert, reset (soft, mixed, hard), copier le SHA ou le message.',
          ],
        },
        { type: 'h', text: 'Comparer deux révisions' },
        {
          type: 'list',
          items: [
            '**Comparer** deux branches, tags, commits ou stashs : clic droit › « Comparer avec main » (la branche courante) ou « Comparer à partir d’ici… », ou palette de commandes ({key:palette}) › « Comparer des révisions… ». Les champs **De** et **À** acceptent aussi un SHA, `stash@{0}` ou `HEAD~3`.',
            '**Directe** montre toutes les différences entre les deux ; **Depuis la divergence**, seulement ce que la seconde apporte depuis leur ancêtre commun. Le diff de chaque fichier s’affiche à droite.',
            '**Préparer un hotfix** : depuis la branche du hotfix, comparez-la avec la branche qui contient les corrections, cochez les fichiers voulus puis **Extraire** : ils prennent leur contenu de cette révision, dans la copie de travail et l’index, prêts à être commités (un fichier absent de la révision est supprimé ; Gitsune prévient si des fichiers modifiés localement seraient remplacés).',
            'Sur les fichiers cochés, aussi : **copier les chemins**, **copier le patch** ou **l’enregistrer** (applicable avec `git apply`).',
          ],
        },
        { type: 'h', text: 'Explorer les fichiers' },
        {
          type: 'list',
          items: [
            '**Explorateur** : palette de commandes ({key:palette}) › « Explorer les fichiers du dépôt », menu d’un onglet ou d’un dépôt, ou clic droit sur un commit, une branche ou un tag › « Explorer les fichiers ici ». L’arbre des fichiers de la révision s’affiche à gauche, dossier par dossier ; le fichier choisi à droite, avec coloration syntaxique, aperçu des images, cible d’un lien ou commit d’un sous-module.',
            'Le champ **Révision** accepte une branche, un tag, un SHA ou `HEAD~3` (vide : HEAD) ; le fichier affiché reste ouvert s’il existe dans la nouvelle révision. **Rechercher un fichier** trouve un fichier par son nom dans tout l’arbre (plusieurs mots possibles, Entrée ouvre le premier). Depuis un fichier : copier son chemin, son **blame** dans cette version ou son **historique**. Clic droit sur un fichier d’un commit › « Afficher dans l’explorateur ». L’explorateur lit les commits : la copie de travail n’est jamais modifiée.',
          ],
        },
        { type: 'h', text: 'Rebase interactif' },
        {
          type: 'list',
          items: [
            '**Rebase interactif** : clic droit sur un commit de la branche › « Rebase interactif à partir d’ici… » (ce commit et les suivants), ou palette ({key:palette}) › « Rebase interactif des derniers commits… » (ceux qui ne sont pas encore poussés, sinon les dix derniers). Les commits s’affichent du plus récent au plus ancien, comme dans le graphe.',
            'Pour chaque commit : **Garder**, **Renommer** (nouveau message), **Fusionner** dans le commit gardé juste en dessous (squash : messages réunis et modifiables ; fixup : son message seul) ou **Supprimer**. Réordonnez en glissant la poignée, avec les flèches, ou Alt+↑/↓ ; au clavier, les touches p, r, s, f et d choisissent l’action, comme `git rebase -i`.',
            'Gitsune calcule tout sans toucher à la branche ni aux fichiers, puis applique d’un coup. Si un commit ne s’applique plus à sa nouvelle place, **rien n’est modifié** : le conflit et ses fichiers s’affichent, la liste reste modifiable. L’ancienne version reste accessible par `ORIG_HEAD`. Un nuage signale les commits déjà poussés : les réécrire demandera un push forcé (force-with-lease). Les hooks `pre-rebase`, `commit-msg` et `post-rewrite` s’exécutent ; les commits sont signés si le dépôt le demande.',
          ],
        },
        {
          type: 'tip',
          text: 'Les **statistiques** du dépôt (activité, auteurs, heures de travail, par branche) s’ouvrent depuis la palette ({key:palette}, « Statistiques »).',
        },
      ],
    },
    changes: {
      title: 'Modifications et commits',
      summary: 'Stager des fichiers ou des blocs, écrire le message, commiter et pusher.',
      keywords:
        'stage unstage hunk bloc ligne lignes choisir sélection partiel abandonner discard commit amend message résumé convention conventional commits ia claude intelligence artificielle correcteur orthographe modèle signature push',
      blocks: [
        {
          type: 'p',
          text: 'Les **modifications en cours** ({key:changes}) apparaissent en haut du graphe et dans le panneau de droite : fichiers **unstaged** d’un côté, **staged** (prêts à commiter) de l’autre.',
        },
        {
          type: 'steps',
          items: [
            '**Stagez** un fichier (bouton au survol ou clic droit), plusieurs à la fois (**Ctrl + clic** pour ajouter ou retirer un fichier, **Maj + clic** pour une plage, Ctrl ou Maj + clic sur un dossier de l’arborescence pour tout son contenu ; l’en-tête et le clic droit proposent alors « Stage les N fichiers choisis »), tout d’un coup (« Stage all »), ou seulement certains **blocs** depuis le diff du fichier (« Stage hunk »). Avec **Ignorer les espaces**, Stage hunk, Discard et le choix de lignes ne prennent que les modifications affichées : celles qui ne touchent que des espaces restent où elles sont.',
            '**Ligne par ligne** : dans le diff d’un fichier modifié, cliquez dans la marge (numéros de ligne) des lignes ajoutées ou supprimées à prendre ; **Maj+clic** choisit une plage, **glisser** en prend plusieurs. La barre en bas propose alors « Stage les lignes », « Unstage les lignes » côté staged, ou « Abandonner les lignes » ; clic droit sur une ligne pour la seule ligne. Échap vide le choix.',
            '**Écrivez le résumé** du commit, puis une description facultative (Markdown accepté). La zone indique la branche visée ; un cadenas signale une branche protégée.',
            '**Commitez** ({key:commit}), ou « Commit puis push » en une fois. « Amend » remplace le dernier commit.',
            '**Co-auteur IA** (liste « Sans IA » à droite de l’auteur) : Claude, GitHub Copilot, Cursor, ou un co-auteur ajouté dans Réglages › Git (« Nom <adresse> », pour Codex, Gemini…). Le message reçoit la ligne `Co-authored-by`, que GitHub, GitLab et Azure DevOps affichent avec le commit. Le choix est gardé pour les commits suivants du dépôt, jusqu’à la fermeture de Gitsune.',
          ],
        },
        {
          type: 'list',
          items: [
            '**Abandonner** une modification (fichier, bloc ou lignes) demande confirmation : elle est perdue. Un fichier dont seules les fins de ligne (CRLF / LF), l’encodage ou les droits ont changé s’abandonne aussi : il est réécrit depuis l’index.',
            '**Conventional Commits** : si le dépôt suit la convention (voir [paramètres du dépôt](#repoSettings)), le résumé est vérifié et Tab complète le type proposé.',
            '**Message rédigé par l’IA** : le bouton ✦ du résumé fait rédiger le message d’après le diff indexé et le style des derniers commits (convention du dépôt comprise) ; un second clic l’arrête. Le bouton loupe, à côté d’Amend, fait **relire** les modifications indexées avant le commit. Voir [Aides IA](#assist).',
            '**Correcteur orthographique** : mots soulignés, clic droit pour les suggestions ou l’ajout au dictionnaire. Langues dans Réglages › Orthographe (ou par dépôt).',
            '**Signature** des commits (OpenPGP, SSH, X.509) : à activer dans les paramètres du dépôt, section Signature.',
            '**Références cassées** : une branche (souvent distante) ou un tag qui désigne un commit absent de la copie (fetch interrompu, clone partiel, dossier `alternates` introuvable, dépôt abîmé) n’empêche plus d’ouvrir le dépôt ; un bandeau la signale, et **Réparer** la retire puis fait un fetch (les branches distantes reviennent). La palette propose aussi « Vérifier le dépôt ». Une branche courante cassée ne peut pas être retirée : changez de branche, puis fetch, ou clonez à nouveau.',
            '**Stash** : mettez de côté les modifications (bouton Stash de la barre d’outils) et reprenez-les plus tard (Pop, ou double-clic dans la barre latérale). Un **clic** sur un stash (barre latérale ou graphe) montre ses changements, fichiers non suivis compris, et le diff de chaque fichier ; Apply, Pop et Drop sont au-dessus de la liste. La fenêtre du stash propose aussi **Conserver les modifications dans les changements en cours** (décochée par défaut) : le stash en garde une copie, la copie de travail ne change pas. Gitsune vérifie ce que le stash contient : il annonce le nombre de fichiers pris, retire un stash vide sans rien toucher, et signale les fichiers qui n’auraient pas été pris (ils restent dans les changements en cours, jamais effacés).',
            'Le **stash choisi** est surligné dans la barre latérale, avec son âge et son numéro (#0 : le plus récent) : plusieurs stashes au même message (« temp », « wip ») se distinguent d’un coup d’œil.',
            '**Fichiers non suivis** : non inclus par défaut dans un stash, comme `git stash` (la fenêtre en donne le nombre). Un dossier non suivi est pris en entier puis effacé : sur un cache d’outil absent du .gitignore (`.angular/`, `dist/`), le stash et le pop deviennent très lents, mieux vaut l’ajouter au .gitignore. « Remiser et réessayer » n’inclut les fichiers non suivis que si l’un d’eux est en cause.',
            '**Au clavier** : après un clic dans une liste de fichiers (modifications en cours, commit, stash), **Haut** et **Bas** ouvrent le fichier voisin et son diff, **Début** et **Fin** le premier et le dernier.',
          ],
        },
        {
          type: 'tip',
          text: 'Les lignes ajoutées et supprimées par fichier sont désactivées par défaut (plus rapide sur les gros dépôts) : Réglages › Apparence, « Nombre de lignes modifiées ».',
        },
      ],
    },
    branches: {
      title: 'Branches et tags',
      summary: 'Créer, suivre, fusionner, rebaser et nettoyer les branches.',
      keywords:
        'branche checkout créer renommer supprimer suivie upstream suivi fusion merge rebase squash fusionnée protégée tag stash nettoyage principale worktree worktrees copie de travail agent',
      blocks: [
        {
          type: 'p',
          text: 'La barre latérale ({key:sidebar}) liste branches locales, remotes, pull requests, issues, sous-modules, tags et stashes. **Double-clic** sur une branche pour son checkout ; **clic droit** pour toutes les actions, dont **Ouvrir sur GitHub** (ou GitLab, Azure DevOps, Bitbucket) : la page de la branche chez l’hébergeur de son remote (branche publiée seulement). Un **clic droit sur le titre d’une section** la masque (ou en remontre une) ; la liste des sections affichées est aussi dans [Réglages › Apparence](#settings).',
        },
        {
          type: 'list',
          items: [
            '**Créer** une branche : bouton **Branche** de la barre d’outils, ou « Nouvelle branche ici… » sur un commit.',
            '**Push** depuis le menu de n’importe quelle branche locale, pas seulement la courante : vers sa branche suivie, ou **publiée** sur le remote principal (elle la suit ensuite).',
            '**Nettoyer les branches locales** (clic droit sur le titre « Branches locales », menu du bouton Branche ou palette) : les branches fusionnées dans la branche principale (cochées d’office) et celles dont la branche distante a été supprimée (à cocher si leur travail n’est pas fusionné), supprimées en une fois. Ni la branche courante ni les branches principales ne sont proposées. La suppression est forcée (`-D`) : une branche fusionnée par squash ou rebase, ou dans la branche principale depuis une autre branche, part aussi.',
            '**Branche suivie** (upstream) : modifiable par « Branche suivie… » ; ses commits à puller ou à pusher s’affichent à côté du nom. En supprimant la branche locale, une case (décochée) supprime aussi sa branche suivie sur le serveur.',
            '**Merge** (aussi `--no-ff`) et **rebase** depuis le menu d’une branche ; un conflit ouvre l’[assistant de résolution](#conflicts).',
            '**Tags** : « Nouveau tag ici… » sur un commit, puis « Push des tags ». En supprimant un tag, une case (décochée) le supprime aussi sur le serveur.',
          ],
        },
        { type: 'h', text: 'Après la fusion d’une pull request' },
        {
          type: 'list',
          items: [
            'Quand la **branche suivie a été supprimée** sur le serveur, un bandeau propose de passer sur la branche principale et de la mettre à jour, puis de supprimer l’ancienne branche.',
            'Gitsune détecte les fusions **par squash** et **par rebase** : la branche est marquée « fusionnée », et le menu propose « Supprimer (fusionnée dans main) ». Option **Branches distantes fusionnées** (Réglages › Apparence, désactivée par défaut car plus coûteuse) : la même icône sur les branches distantes déjà fusionnées dans la branche principale de leur remote, à supprimer du serveur.',
            'Les **branches protégées** (paramètres du dépôt, ou [règles communes](#repoSettings) à tous les dépôts ou à un espace de travail) portent un cadenas : Gitsune demande confirmation avant de les supprimer ou d’y pousser en force.',
          ],
        },
        { type: 'h', text: 'Worktrees' },
        {
          type: 'list',
          items: [
            'Un **worktree** est une autre copie de travail du même dépôt, sur sa propre branche : relire une PR, corriger un bug urgent ou laisser un agent IA travailler, sans quitter votre branche ni remiser vos modifications.',
            'La section **Worktrees** de la barre latérale les liste avec leur branche : copie principale, worktrees créés par un agent (Claude Code, Codex… : icône de robot), dossier introuvable (à nettoyer). **Double-clic** : l’ouvrir dans un onglet ; **clic droit** : dossier, terminal, verrou, suppression.',
            '**Créer** : bouton **+** de la section, « Nouveau worktree sur cette branche… » dans le menu d’une branche, ou « Relire dans un worktree… » sur une pull request. Une branche distante donne une branche locale qui la suit ; le dossier est proposé à côté du dépôt (`<dépôt>.worktrees/<branche>`).',
            '**Supprimer** retire le dossier, pas la branche ; s’il reste des modifications non commitées, une seconde confirmation le dit clairement. Un worktree **verrouillé** n’est ni supprimé ni nettoyé.',
            'Une branche extraite dans un autre worktree porte une petite icône : Git ne permet pas de l’extraire deux fois.',
          ],
        },
        {
          type: 'tip',
          text: 'Pour un modèle de branches feature / release / hotfix, voir [Git Flow](#flow).',
        },
      ],
    },
    conflicts: {
      title: 'Résoudre les conflits',
      summary: 'Terminer un merge, un rebase ou un cherry-pick interrompu par des conflits.',
      keywords:
        'conflit ia outil externe winmerge beyond compare araxis kdiff3 meld merge rebase cherry-pick revert continuer skip abort la nôtre la leur les deux origine diff3 résolution',
      blocks: [
        {
          type: 'p',
          text: 'Quand une opération s’arrête sur des conflits, un **bandeau** l’indique au-dessus du graphe avec le nombre de fichiers à résoudre et les boutons **Résoudre**, **Continue**, **Skip** (rebase) et **Abort**.',
        },
        {
          type: 'steps',
          items: [
            '**Résoudre** ouvre l’assistant, fichier par fichier et conflit par conflit.',
            'Pour chaque conflit, choisissez **la nôtre** (branche courante), **la leur** (branche fusionnée ou rejouée), **les deux** (dans un ordre ou l’autre) ou l’**origine** ; les boutons portent le nom de chaque branche. Le résultat reste modifiable à la main ; s’il contient encore des marqueurs `<<<<<<<` / `>>>>>>>`, Gitsune prévient avant de le marquer comme résolu. Mêmes options que les diffs : espaces ignorés, symboles invisibles, retour à la ligne, coloration.',
            '**Outil externe** : avec un outil de fusion choisi dans Réglages › Git (WinMerge, Beyond Compare, Araxis Merge, KDiff3, Meld, P4Merge, Sublime Merge, VS Code… ou un autre avec ses arguments), « Ouvrir dans… » y résout le fichier ; à sa fermeture, Gitsune relit le résultat et propose de le marquer comme résolu.',
            '**Proposer avec l’IA** : une proposition par conflit, avec son explication, s’ajoute aux choix (bouton **IA**) ; « Garder les propositions de l’IA » les retient toutes, à relire dans le résultat ([Aides IA](#assist)).',
            'Un fichier résolu est stagé. Quand tout est résolu, **Continue** termine l’opération (le commit de merge, l’étape suivante du rebase…).',
          ],
        },
        {
          type: 'tip',
          text: '**Abort** remet le dépôt dans l’état d’avant l’opération : rien n’est perdu de ce qui était commité.',
        },
      ],
    },
    history: {
      title: 'Blame et historique',
      summary: 'Qui a écrit chaque ligne, les commits d’un fichier et les versions d’une ligne.',
      keywords:
        'blame annoter annotation auteur ligne historique fichier log follow renommage pull request pr origine version précédente',
      blocks: [
        {
          type: 'p',
          text: 'Depuis le **clic droit** sur un fichier (modifications en cours ou détail d’un commit), ou les boutons de l’en-tête de son diff : **Blame** et **Historique du fichier**.',
        },
        {
          type: 'list',
          items: [
            '**Blame** : pour chaque bloc de lignes, l’auteur, le commit et sa date ; la barre colorée est d’autant plus franche que la modification est récente. Les lignes pas encore commitées sont signalées. Un clic ouvre la fiche du commit : message, auteur, **pull request d’origine** (cherchée chez GitHub ou GitLab pour ce seul commit), « Voir dans le graphe », « Diff du fichier ».',
            '**Blame avant ce commit** : annote la version d’avant (renommage suivi), pour remonter le temps pas à pas.',
            '**Historique de cette ligne** (clic droit sur une ligne) : ses versions successives, de la plus récente à celle qui l’a créée, même à travers des insertions plus haut ou un renommage du fichier.',
            '**Historique du fichier** : les commits de la branche courante qui le modifient, avec le diff de chacun ; « Suivre les renommages » continue sous l’ancien nom. La liste se charge par pages en descendant.',
          ],
        },
        {
          type: 'tip',
          text: 'Les références `#123` d’un message de commit sont cliquables : une PR fusionnée en « squash » y est souvent citée.',
        },
      ],
    },
    remotes: {
      title: 'Fetch, pull et push',
      summary:
        'Récupérer et envoyer des commits, régler la stratégie de pull et le fetch automatique.',
      keywords:
        'remote fetch pull push récupération rebase merge avance rapide ff-only push forcé force-with-lease prune élaguer automatique arrière-plan principal primaire ajouter un remote',
      blocks: [
        {
          type: 'list',
          items: [
            '**Fetch** récupère les nouveautés de tous les remotes (avec élagage des branches supprimées) ; **Pull** les intègre à la branche courante ; **Push** envoie vos commits.',
            '**Une opération à la fois** par dépôt : pendant un pull, un push, un fetch, un stash, un checkout…, son bouton tourne et les autres commandes attendent ; une opération lancée entre-temps est refusée avec un message, et les fichiers à moitié écrits ne s’affichent pas dans les modifications en cours. Le fetch automatique ne bloque rien : une opération demandée attend sa fin.',
            '**État de l’hébergeur** : le bouton GitHub (Bitbucket, Azure DevOps, GitLab.com) à droite de la barre d’outils porte une pastille de couleur selon son état (verte : tout va bien, jaune : lenteurs, orange : panne partielle, rouge : panne majeure, bleu : maintenance). Sa flèche montre les incidents en cours, les services touchés et un lien vers la page de statut. La page publique est lue sans compte, toutes les 5 minutes au plus, et seulement quand un dépôt de cet hébergeur est affiché ; un fetch, un pull ou un push en échec le rappelle. Pas d’état pour un serveur auto-hébergé (GitHub Enterprise Server…).',
            '**Stratégie de pull** : merge, rebase ou avance rapide seulement. Globale dans Réglages › Git, ou propre au dépôt (menu du bouton Pull, ou [paramètres du dépôt](#repoSettings)).',
            '**Modifications locales protégées** : un pull, un merge, un checkout (branche ou commit), un rebase, un cherry-pick, un revert ou l’apply d’un stash qui écraserait un fichier modifié localement est refusé sans rien toucher, avec la liste des fichiers en cause. **Remiser (stash) et réessayer** les met de côté, relance l’opération puis les réapplique (pop) ; en cas de conflit, le stash est gardé.',
            '**Push forcé** : vérifie d’abord que la branche distante n’a pas bougé depuis votre dernier fetch, pour ne pas écraser le travail d’un autre.',
            '**Plusieurs remotes** : « Push vers » (menu du bouton Push, d’une branche ou d’un onglet) envoie la branche sur le remote choisi ; une branche sans branche suivie la reçoit alors sur ce remote. Le menu du bouton Fetch récupère un seul remote ; « suivi » marque celui de la branche suivie.',
            '**Créer une pull request** (menu du bouton Push ou d’une branche) : ouvre la page de création chez l’hébergeur du remote choisi (GitHub, GitLab, Azure DevOps, Bitbucket), vers sa branche par défaut. La branche y est d’abord poussée si elle n’y est pas encore, ou si elle a des commits à pousser.',
            '**Fetch automatique** : toutes les N minutes, aussi pour les onglets en arrière-plan (leurs badges restent à jour) et quand la fenêtre est réduite. Réglages › Git, ou par dépôt. Un dépôt à plusieurs remotes les récupère tous, même si l’un d’eux échoue (hôte SSH injoignable, clé refusée) : l’erreur nomme le remote en cause. Un serveur qui ne répond plus est abandonné après 90 secondes, sans retenir les autres onglets ; un fetch automatique en échec attend l’intervalle suivant. **Fetch de tous les onglets** : clic droit sur la barre d’onglets ou palette de commandes ({key:palette}) ; « Fetch des onglets du groupe » dans le menu d’un groupe. **Fetch avec pull et push** (Réglages › Git) : un pull récupère tous les remotes et un push est suivi d’un fetch ; dans la barre latérale, les commits à tirer (bleu) et à pousser (vert) de chaque branche restent à jour.',
            '**Remotes** : ajoutez-en depuis la barre latérale (bouton + ou clic droit sur le titre de la section), en choisissant le dépôt dans **Mes dépôts** (la liste de vos comptes, comme pour un clone : double-clic pour l’ajouter) ou en saisissant son URL. Le nom proposé est `origin` s’il est libre, sinon le propriétaire du dépôt ; le protocole (HTTPS ou SSH) suit celui des remotes existants. Le nouveau remote est aussitôt récupéré (fetch). **Remote principal** : pull requests, issues, liens « Ouvrir sur… », état de l’hébergeur et avatars passent par lui ; par défaut `origin`, sinon le premier remote hébergé. Pour qu’un dépôt créé sur Azure DevOps travaille avec GitHub, clic droit sur le remote GitHub › **Définir comme remote principal** (ou l’étoile dans les paramètres du dépôt, ou la case du dialogue d’ajout) ; une étoile le signale dans la barre latérale. Le choix est gardé dans le `.git/config` du dépôt (`gitsune.primaryRemote`) et suit le remote s’il est renommé. Leur compte se choisit dans les paramètres du dépôt, section « Remotes et comptes ». **Ouvrir sur GitHub** (Azure DevOps, GitLab…) : bouton à droite de la barre d’outils (clic droit pour les autres remotes), menu d’un onglet ou palette de commandes.',
          ],
        },
        {
          type: 'tip',
          text: 'Une coupure réseau pendant un transfert est retentée automatiquement une fois. Le détail des erreurs reste dans le centre de notifications (la cloche) et le journal de l’application.',
        },
      ],
    },
    accounts: {
      title: 'Comptes et hébergeurs',
      summary: 'GitHub, Azure DevOps, GitLab, Bitbucket : jetons, clés SSH et compte par dépôt.',
      keywords:
        'compte github gitlab azure devops bitbucket enterprise jeton token trousseau ssh clé ed25519 agent identité auteur sso entra microsoft windows ntlm kerberos serveur collection tfs oauth code connexion saml limite',
      blocks: [
        {
          type: 'p',
          text: 'Ajoutez vos comptes dans Réglages › **Comptes** (aussi depuis le bouton de la barre d’onglets). Les jetons sont rangés dans le **trousseau du système**, jamais dans un fichier.',
        },
        {
          type: 'list',
          items: [
            '**Plusieurs comptes** par hébergeur : le compte de chaque remote se choisit dans les paramètres du dépôt (Remotes), si bien que deux remotes d’un même hôte peuvent utiliser chacun le leur ; à défaut, le premier compte de l’hôte est utilisé. Les **sous-modules** ont aussi leur compte (même section, ou « Compte… » dans leur menu) : sinon, celui du remote du dépôt qui partage leur hôte et leur propriétaire, pas forcément celui d’`origin`. **Vérifier l’accès**, dans l’édition d’un remote, teste l’URL et le compte sans rien récupérer.',
            '**Clés SSH** (Réglages › Clés SSH) : agent SSH, clé par compte, création d’une clé ed25519 (phrase de passe dans le trousseau) ou ajout d’une clé existante (`.pub`, laissée à sa place), copie de la clé publique dans le presse-papier, envoi à GitHub (portée « write:public_key » du jeton ; en cas d’échec, Gitsune propose d’ouvrir la page de GitHub avec la clé copiée). Organisation avec SSO (SAML) : autorisez la clé et le jeton pour l’organisation (« Configure SSO »). La corbeille d’une clé la **supprime** du disque (clé privée et `.pub`, après confirmation), avec sa phrase de passe et son association aux comptes.',
            '**GitHub** : un jeton d’accès personnel (classique ou à granularité fine), ou, quand Gitsune la propose, la connexion par code **Se connecter avec GitHub** (github.com) : le code est copié et la page de GitHub s’ouvre, collez-le puis autorisez Gitsune ; le jeton obtenu va au trousseau, comme un jeton personnel. Organisation protégée par SAML : autorisez le jeton pour elle (« Configure SSO »), Gitsune le signale. Limite de requêtes atteinte : Gitsune patiente puis réessaie, et vous prévient si elle persiste.',
            '**Azure DevOps** : trois façons de se connecter. **Jeton (PAT)** ; **Microsoft (SSO)** pour dev.azure.com : « Se connecter avec Microsoft » copie un code et ouvre la page de connexion, où l’on se connecte avec son compte professionnel (MFA, accès conditionnel) ; la session est gardée dans le trousseau et renouvelée seule. **Compte Windows** pour un Azure DevOps Server : adresse du serveur et chemin de la collection (`tfs/DefaultCollection`), puis votre session Windows (Kerberos ou NTLM) sert, sans mot de passe ni jeton — sous Windows seulement, en HTTPS.',
            '**Identité Git** (nom et adresse des commits) : globale dans Réglages › Git, ou propre au dépôt.',
            'Une **portée** de jeton manquante (issues, projets…) est signalée par son nom, à ajouter chez l’hébergeur ; pour un jeton classique GitHub, « Vérifier » liste aussi celles qui manquent. « Vérifier » (GitHub, GitLab, Azure DevOps, Bitbucket) teste le jeton avant l’enregistrement, complète l’identifiant et propose l’adresse publique du compte ; pour Bitbucket, saisissez d’abord votre nom d’utilisateur (mot de passe d’application) ou l’adresse du compte (jeton d’API).',
          ],
        },
      ],
    },
    pullRequests: {
      title: 'Pull requests et issues',
      summary: 'Suivre les PR, leurs relectures et vérifications, gérer issues et tableaux.',
      keywords:
        'pull request pr relecture review relire revue commenter approuver demander des changements fil discussion résoudre ia vérifications ci checks pile issues tableaux projects boards azure boards gitlab bitbucket étiquettes',
      blocks: [
        {
          type: 'list',
          items: [
            '**Pull requests** (GitHub, Azure DevOps, GitLab) : bouton de la barre d’outils ou barre latérale. État de relecture, vérifications (CI) détaillées, checkout de la branche, PR fermées.',
            '**Piles** : les PR qui s’appuient les unes sur les autres sont regroupées.',
            '**Mon travail** : action de l’accueil. À gauche, les branches de vos dépôts récents qui attendent un push (commits en avance) ou qui n’ont jamais été poussées (les vôtres, pas encore fusionnées), et les remises en attente ; **Push** sur la branche courante, double-clic pour ouvrir le dépôt. À droite, **vos pull requests ouvertes** et les **relectures demandées**, sur tous vos comptes GitHub, GitLab et Azure DevOps (quelques requêtes par compte, gardées 5 minutes ; **Actualiser** les relit). Une PR s’ouvre en relecture dans Gitsune : dans son clone local, retrouvé parmi les dépôts récents et les espaces de travail d’après leurs remotes, sinon Gitsune propose de le cloner (avec le bon compte) puis ouvre la relecture. Les **relectures demandées** sont vérifiées toutes les 10 minutes : leur nombre s’affiche en pastille sur l’action « Mon travail », et chaque nouvelle demande donne une notification (Réglages › Git, « Surveiller les relectures demandées »). Avec un site Jira connecté (Réglages › Liens et tickets), les **tickets Jira qui vous sont assignés** et pas encore terminés s’ajoutent sous les branches, du plus récemment modifié au plus ancien (clic : ouvrir dans Jira).',
            '**Pull requests de l’organisation** (GitHub, GitLab, Azure DevOps) : action **Pull requests** de l’accueil, ou la palette. Choisissez le compte et l’organisation (un **groupe** GitLab, sous-groupes compris, ou un **projet** Azure DevOps), puis filtrez les dépôts par nom (filtre enregistré dans le compte, modifiable aussi dans Comptes, et appliqué à la liste des dépôts du clone, avec **Tout afficher** pour l’ignorer) : texte contenu ou motif avec `*` (`equipe-*`, `*-api`), plusieurs motifs séparés par des espaces, `!motif` pour exclure. Toutes les pull requests ouvertes des dépôts retenus s’affichent dans une seule liste : **À relire par moi** (relecture demandée, signalée d’une barre orange), **Les miennes**, brouillons masquables, recherche et tri ; un clic ouvre sa **relecture dans Gitsune**, comme dans « Mon travail » (clone proposé s’il n’y en a pas) ; clic droit pour le navigateur. Seuls les dépôts qui ont des PR ouvertes sont interrogés, par lots ; la liste des dépôts est gardée 30 minutes (**Actualiser** la relit). Sans filtre, une très grande organisation n’est pas lue d’office.',
            '**Relire une PR** (GitHub, GitLab, Azure DevOps) : bouton **Relire** d’une carte, ou son titre. Onglet **Conversation** : description, commentaires, revues et fils de discussion (répondre, résoudre, « Voir dans le diff »). Onglet **Fichiers** : diff de tous les fichiers, **unifié ou côte à côte**, liste à plat ou en **arborescence** (mêmes réglages que la vue de diff et les autres listes), espaces ignorés, symboles invisibles et retour à la ligne au-dessus de la liste, largeur de la liste réglable au séparateur ; {key:find} recherche dans tous les fichiers, et déplie celui du résultat s’il était replié ; la case **Vu** d’un fichier le replie et le grise, pour reprendre la revue plus tard (avancement « vus / total » au-dessus de la liste) : gardé par GitHub, mémorisé sur ce poste pour GitLab et Azure DevOps ; un fichier modifié depuis est signalé **Modifié depuis** ; un fichier trop volumineux pour l’hébergeur (sans diff) s’affiche avec **Afficher le diff**, calculé dans votre copie (commits de la PR récupérés par un fetch) ; le **+** au survol d’une ligne la commente (Maj+clic sur un autre **+** pour une plage). Les commentaires de ligne restent **en attente** jusqu’à **Terminer la revue** : synthèse, puis **Commenter**, **Approuver** ou **Demander des changements** (synthèse obligatoire) ; tout part d’un bloc. Sur sa propre PR, seul le commentaire est possible. « Fils ouverts » ne montre que les fils non résolus.',
            '**GitLab** : les commentaires partent en brouillons publiés d’un bloc, l’approbation suit ; pas de « Demander des changements » (absent de l’API de GitLab). **Azure DevOps** : « Demander des changements » vote « En attente de l’auteur » ; le diff est calculé dans le dépôt local : faites un **fetch** si Gitsune signale des commits absents.',
            '**Relire la PR avec l’IA** (fonctions IA activées) : l’IA lit le diff, le titre et la description, et propose des remarques (bloquant, à vérifier, suggestion) à leur ligne, avec une synthèse. **Ajouter à ma revue** en fait un commentaire en attente, modifiable ; la synthèse peut remplir celle de la revue. Rien n’est publié sans vous ([Aides IA](#assist)).',
            '**Issues** (GitHub, GitLab, Azure Boards, Bitbucket) : depuis la palette ({key:palette}, « Issues ») : filtres, détail et commentaires, création, fermeture, étiquettes, personnes assignées, branche pour une issue.',
            '**Tableaux** : GitHub Projects, tableaux GitLab et Azure Boards, avec glisser-déposer des cartes. Chez GitHub, **Nouveau projet** (bouton +) en crée un, lié au dépôt, avec les colonnes Todo, In Progress et Done (portée `project`).',
          ],
        },
        {
          type: 'tip',
          text: 'Les références `#12`, `!34`, `AB#12` des messages de commit deviennent des liens, comme les adresses web et électroniques (ouvertes dans la messagerie) ; ajoutez vos propres règles (Jira, Linear…) dans Réglages › Liens et tickets. **Connecteur Jira** (facultatif, même section) : un site Jira (Cloud ou auto-hébergé, jeton gardé dans le trousseau et envoyé seulement à l’adresse pour laquelle il a été saisi : après un changement d’adresse, saisissez-le de nouveau) repère ses clés (`GSN-42`) et leurs pastilles montrent le titre, le statut en couleur, le type, la priorité et la personne assignée, au survol et dans le détail du commit. Un serveur Jira interne (adresse privée, `localhost`), ou un Jira Cloud joint à travers un VPN ou un proxy d’entreprise (Zscaler, Netskope…) qui répond par une adresse privée, demande de cocher « Réseau local ou proxy d’entreprise » dans ses réglages : sinon Gitsune refuse ces adresses. Un site déclaré « Server / Data Center » qui est en fait Jira Cloud reste interrogé correctement.',
        },
      ],
    },
    security: {
      title: 'Sécurité',
      summary:
        'Alertes GitHub Advanced Security (code scanning, Dependabot, secrets) et fichiers SARIF.',
      keywords:
        'sécurité ghas github advanced security code scanning codeql dependabot dépendances vulnérabilités secret scanning secrets sarif ci analyse alerte dependency review artefact actions introduite corrigée diff marqueur',
      blocks: [
        {
          type: 'p',
          text: 'Le bouton **Sécurité** de la barre d’outils (dépôt GitHub) ou la palette ({key:palette}) ouvre la vue Sécurité. Rien n’est lu chez GitHub avant son ouverture ; chaque liste est gardée cinq minutes, **Actualiser** la relit.',
        },
        {
          type: 'list',
          items: [
            '**Code scanning** (CodeQL ou un autre outil) : les alertes ouvertes de **cette branche**, de **sa PR** (pull request ouverte depuis la branche) ou de la **branche par défaut**. CodeQL en configuration par défaut n’analyse que la branche par défaut, les branches protégées et les pull requests vers elles : une branche de travail se voit à travers sa PR.',
            '**Dependabot** : les dépendances vulnérables de la branche par défaut (paquet, avis, manifeste).',
            '**Secrets** : les secrets publiés détectés dans le dépôt (souvent réservés aux administrateurs). Gitsune ne lit jamais leur valeur.',
            '**Fichier SARIF** : les résultats d’une analyse faite ailleurs, en CI le plus souvent, quand GitHub Advanced Security n’est pas activé sur le dépôt. Les derniers fichiers ouverts restent proposés.',
          ],
        },
        {
          type: 'p',
          text: 'La liste se regroupe par **sévérité**, **règle** ou **fichier**. Le détail montre le message, l’aide de la règle, et pour CodeQL le **chemin des données** de la source au point sensible ; un clic sur un emplacement ouvre le fichier à la bonne ligne (blame). Un chemin absolu d’un SARIF produit sur une autre machine est ramené au dépôt d’après le nom de son dossier.',
        },
        {
          type: 'list',
          items: [
            '**Ce que change la branche** : en code scanning, sur la branche ou sa PR, **Introduites** montre les alertes absentes de la branche par défaut, **Corrigées** celles que la branche fait disparaître (encore ouvertes sur la branche par défaut).',
            '**Dependency review** (Dependabot › Changements de la branche) : les dépendances ajoutées ou retirées depuis la branche cible de la PR (sinon la branche principale), avec leur licence et leurs vulnérabilités connues. La branche doit être publiée sur GitHub.',
            '**Artefacts de la CI** (Fichier SARIF) : les artefacts de GitHub Actions de la branche ; Gitsune télécharge l’archive choisie et réunit ses fichiers `.sarif` en un rapport.',
            '**Dans les diffs** : une fois les alertes chargées (ou un SARIF ouvert), une pastille marque les lignes concernées ; un clic ouvre la vue Sécurité sur le problème.',
          ],
        },
        {
          type: 'tip',
          text: 'Accès refusé : GitHub Advanced Security n’est peut-être pas activé sur le dépôt, ou le jeton n’a pas la portée `security_events` (jeton classique) ou la permission de lecture des alertes (jeton à granularité fine) ; voir [Comptes](#accounts).',
        },
      ],
    },
    flow: {
      title: 'Git Flow',
      summary: 'Branches feature, release, hotfix et bugfix, compatibles avec `git flow`.',
      keywords: 'git flow feature release hotfix bugfix develop démarrer terminer préfixes',
      blocks: [
        {
          type: 'steps',
          items: [
            '**Initialisez** Git Flow dans les paramètres du dépôt, section **Git Flow** : branches de production et de développement, préfixes (`feature/`, `release/`…).',
            '**Démarrez** une branche dans cette même section, ou depuis la flèche du bouton **Branche** de la barre d’outils : Feature…, Release…, Hotfix… ou Bugfix…, et Terminer une branche…. Quand Git Flow est actif, le badge **Flow** à côté du nom de la branche le rappelle (branches de développement et de production dans son infobulle) et ouvre le même menu ; le badge **LFS** indique de même un dépôt qui utilise Git LFS et ouvre ses paramètres.',
            '**Terminez-la** (« Terminer une branche… », ou clic droit sur la branche › « Terminer la feature… », « Terminer la release… » : une fenêtre simplifiée) : fusion dans les bonnes branches, tag pour une release ou un hotfix.',
            '**Clic droit sur une branche locale › Git Flow** : Démarrer une feature…, un bugfix…, une release… ou un hotfix… (celles qui partent de cette branche en premier : develop pour feature, bugfix et release, la branche de production pour hotfix), et les paramètres Git Flow.',
          ],
        },
        {
          type: 'tip',
          text: 'La configuration est celle de `git flow` (section `gitflow` du `.git/config`) : les deux outils s’utilisent indifféremment.',
        },
      ],
    },
    repoSettings: {
      title: 'Paramètres du dépôt',
      summary: 'Réglages propres à un dépôt, enregistrés dans son `.git/config`.',
      keywords:
        'paramètres dépôt identité remotes signature branche principale protégées récupération graphe masquées messages convention longueur modèle règles communes espace de travail héritage includeif gitconfig',
      blocks: [
        {
          type: 'p',
          text: 'Ouvrez-les par la palette ({key:palette}, « Paramètres du dépôt… »). Ils sont rangés dans le `.git/config` du dépôt : `git` les lit aussi.',
        },
        {
          type: 'table',
          head: ['Section', 'Contenu'],
          rows: [
            ['Identité', 'Auteur des commits de ce dépôt.'],
            ['Remotes et comptes', 'URL des remotes et compte utilisé pour chacun.'],
            ['Signature', 'Signer les commits (OpenPGP, SSH, X.509), clé, test.'],
            [
              'Branches',
              'Branche principale et **branches protégées** (motifs comme `release/*`).',
            ],
            ['Récupération', 'Stratégie de pull, élagage, fetch automatique.'],
            ['Git Flow', 'Voir [Git Flow](#flow).'],
            ['Graphe', '**Branches masquées** et portée du graphe à l’ouverture.'],
            ['Hooks', 'Voir [Hooks et sources partagées](#hooks).'],
            ['.gitignore, .gitattributes, LFS', 'Voir [Fichiers et LFS](#files).'],
            [
              'Messages',
              'Conventional Commits (types, portées, blocage), longueur du résumé, modèle.',
            ],
            ['Assistants IA', 'Voir [Assistants IA](#ai).'],
          ],
        },
        { type: 'h', text: 'Règles communes et espaces de travail' },
        {
          type: 'p',
          text: 'Branches protégées et masquées, branche principale, portée du graphe, récupération automatique, langues du correcteur, convention et longueur des messages se définissent aussi pour **tous les dépôts** (Réglages › Règles communes, fichier de Gitsune inclus par `~/.gitconfig`) ou pour les dépôts d’un **espace de travail** (bouton « Règles… » de Réglages › Git › Espaces de travail, fichier inclus par Git avec `includeIf`).',
        },
        {
          type: 'list',
          items: [
            '**Listes** (branches protégées, masquées) : elles s’additionnent. Une valeur héritée s’affiche avec son niveau (« commun », « espace : … ») et se modifie à ce niveau.',
            '**Valeurs simples** et **convention** (types, portées, blocage ensemble) : le niveau le plus précis l’emporte, dépôt puis espace puis commun ; « Hériter » reprend celle du niveau supérieur.',
            '**Se passer des règles héritées** : décochez « Appliquer les règles communes et de l’espace de travail » en tête des sections (`gitsune.inherit = false`).',
          ],
        },
        {
          type: 'tip',
          text: '« Hériter » laisse un réglage suivre le niveau supérieur, puis la configuration globale de Gitsune ou de Git.',
        },
      ],
    },
    hooks: {
      title: 'Hooks et sources partagées',
      summary: 'Scripts lancés par Git, partagés entre dépôts ou fournis par l’équipe.',
      keywords:
        'hooks pre-commit commit-msg pre-push husky githooks core.hooksPath globaux sources partagées skills équipe mise à jour éditeur nouveau hook ia claude rédiger script modèles bibliothèque using csproj ticket déploiements espaces de travail héritage exception plan',
      blocks: [
        {
          type: 'p',
          text: 'Gitsune exécute les hooks de ses propres opérations : commit, merge, rebase, checkout, push… La section **Hooks** des paramètres du dépôt montre ceux qui sont actifs et ceux que fournit le dépôt (`.githooks/`, `.husky/`…).',
        },
        {
          type: 'list',
          items: [
            '**Lier** un dossier de hooks (`core.hooksPath`) : ils suivent les mises à jour du dépôt. **Copier** dans `.git/hooks` : copie figée.',
            'Chaque hook s’active ou se désactive un par un.',
            '**Hook qui refuse** un commit ou un push : sa sortie s’affiche, et **Continuer sans hooks** refait l’opération sans les hooks qui peuvent refuser (comme `--no-verify`) ; après « Commit et push », le push suit. Les hooks voient le PATH de votre shell de connexion (`node`, `npx`, `python`, `dotnet`…), comme dans un terminal, même quand Gitsune est lancé depuis le Dock ou le Finder.',
            '**Hooks globaux** (Réglages › Hooks) : pour tous les dépôts. Une fois le dossier choisi ou créé, **Nouveau hook** en ajoute un (prérempli, rendu exécutable) et le crayon ouvre l’éditeur : coloration, propositions ({key:editorComplete}) des arguments du hook (`$1`…), variables, commandes `git` et modèles (`if`, `while read`…), enregistrement ({key:editorSave}).',
            '**Modèles** (éditeur d’un hook global) : une bibliothèque de hooks courants, prêts à l’emploi. .NET : trier les `using` des fichiers `.cs` et les éléments des `.csproj` / `.props` (moins de conflits, plus faciles à résoudre), vérifier `dotnet format`. Messages : référence de ticket obligatoire en tête (`ABC-123`, `AB#123`, `#123`), ticket repris du nom de la branche, Conventional Commits. Qualité : espaces et marqueurs de conflit, fichiers trop gros, secrets. Envoi : branches protégées, tests avant l’envoi ; et dépendances modifiées après un merge. Sur un nouveau hook, le modèle fixe le hook et son script ; sur un hook existant, il s’ajoute au script, dans une section à part. Les tris passent par l’index : seul ce qui est indexé est trié. Certains se règlent par `git config` (motif de ticket, taille maximale, branches protégées, commande de tests), indiqué sous le modèle.',
            '**Rédiger avec l’IA** (éditeur d’un hook global) : décrivez ce que le hook doit faire, ou la modification voulue ; l’IA écrit le script en tenant compte des arguments du hook, et il arrive dans l’éditeur. Rien n’est enregistré : relisez, revenez au script précédent si besoin, puis enregistrez ([Aides IA](#assist)).',
            '**Sources partagées** (en tête des onglets Réglages › **Hooks** et Réglages › **Skills**) : un dépôt Git ou un dossier, même sur un partage réseau, qui fournit des hooks et des skills à l’équipe — un dépôt commun, ou un dépôt par type de ressource (réglage **Contenu utilisé** : hooks, skills, ou les deux). Un dépôt dédié peut ranger ses skills (`<nom>/SKILL.md`) ou ses hooks à la racine ; une source organisée comme un projet est reconnue aussi (`.claude/skills/`, `.github/skills/`, instructions dans `.github/instructions/`), et l’option **Sous-dossiers** cherche les skills rangées par thème (`dotnet/revue/SKILL.md`), chacune gardant le nom de son dossier. Chaque onglet montre les sources de son type, puis les éléments de l’utilisateur (hooks globaux, skills personnelles). Gitsune en garde une copie à jour. Les mises à jour sont **proposées** par défaut ; en « Automatiques » (choix explicite), une version est appliquée puis signalée avec ce qu’elle ajoute ; trois réglages de la source choisissent ce qui passe sans validation : **nouvelles skills** (oui par défaut), **outils autorisés** (`allowed-tools`) modifiés et **nouveaux exécutables** (non par défaut). Une version qui ajoute un hook, ou ce qui n’est pas accepté, est proposée avec le détail à valider : une **pastille** « Mise à jour à valider » reste dans la barre d’onglets tant qu’elle n’est pas appliquée, et ouvre ce détail.',
            '**Globales ou spécifiques** (Réglages › Skills) : l’onglet **Globales** installe les skills dans vos dossiers d’utilisateur, valables dans tous vos dépôts sans rien y écrire : `~/.claude/skills` (Claude Code), `~/.copilot/skills` (GitHub Copilot en mode agent : VS Code, Visual Studio, Copilot CLI) et `~/.agents/skills` (dossier commun à plusieurs assistants, lu aussi par Copilot : un seul des deux suffit pour lui). L’onglet **Spécifiques** déploie dans des dépôts choisis (`.claude/skills/`, `.github/skills/`…), partagés avec l’équipe par un commit : vue **Déploiements**, ou page [Assistants IA](#ai) d’un dépôt. Une source Git suit au choix les **tags vX.Y.Z** ou **une branche** (chaque commit poussé, sans tag ; branches proposées) ; un dépôt sans tag suit d’office sa branche par défaut, et changer de mode ou de branche vérifie aussitôt.',
            '**Hooks globaux ou spécifiques** (Réglages › Hooks, mêmes onglets) : l’onglet **Globaux** règle le dossier de hooks globaux, lancés par Gitsune dans tous vos dépôts sans rien y écrire, qu’une source peut fournir (**Utiliser comme hooks globaux**). L’onglet **Spécifiques** pose les hooks d’une source dans des dépôts choisis (vue **Déploiements**, ou page [Assistants IA](#ai) d’un dépôt) : liés à la copie de la source sans rien commiter (`core.hooksPath`, ils suivent ses mises à jour), ou copiés dans `.githooks/` et partagés par un commit. Les hooks d’une source vont ensemble dans un dépôt ; un hook du dépôt remplace le hook global du même nom.',
            '**Déploiements par espace de travail** (accueil › carte Espaces de travail › **Déploiements**, menu ⋯ d’un espace, palette, ou Réglages › Skills › **Spécifiques** › **Choisir les dépôts…**) : pour une source, cochez un espace pour déployer ses skills, instructions et hooks dans **tous ses dépôts**, y compris ceux qui y seront ajoutés ; un dépôt hérite de son espace, et cocher ou décocher un élément sur lui crée une **exception** (badge `+1 −1`, **Revenir à l’héritage**), ou l’**exclut**. Les dépôts récents hors espace ont chacun leur propre règle. L’arbre suit les dossiers de l’espace (repliables, chacun trié par ordre alphabétique) ; la vue occupe toute la largeur et ses colonnes se redimensionnent en glissant leurs séparateurs (double-clic : taille par défaut). **Vue d’ensemble** montre la même chose en matrice dépôts × éléments. La colonne **Plan** liste ce qui sera ajouté ou retiré dans chaque dépôt avant **Appliquer** ; les fichiers partagés vont, au choix, sur une nouvelle branche `chore/gitsune-sources-<version>`, puis attendent un commit. Tout décocher pour un espace retire de ses dépôts ce que la règle y avait posé (pour ne garder que le déploiement global). Une règle ne retire que ce qu’une règle a posé, jamais un élément déployé à la main ni un fichier modifié dans le dépôt (laissé en place, à régler depuis sa page [Assistants IA](#ai)).',
            'Un dépôt ajouté plus tard à un espace couvert par une règle (clone, nouveau dossier) n’est jamais modifié d’office : une **pastille** sur le bouton **Déploiements** compte les dépôts qui ont des changements en attente, et ouvre la vue sur une source concernée ; relisez le **Plan**, puis **Appliquer**. Dans la page [Assistants IA](#ai) d’un dépôt, un élément posé par une règle porte l’icône des couches et indique l’espace dont il hérite, avec **Ouvrir dans Déploiements** ; le retirer à la main ne suffit pas, le prochain **Appliquer** le remet, sauf exception sur le dépôt (décocher l’élément ou exclure le dépôt).',
          ],
        },
        {
          type: 'tip',
          text: 'Un hook est du code exécuté sur votre machine : n’activez que ceux dont vous connaissez la provenance.',
        },
      ],
    },
    ai: {
      title: 'Assistants IA',
      summary: 'Instructions, skills et prompts lus par Claude, Copilot, Codex, Cursor…',
      keywords:
        'ia ai claude copilot codex cursor gemini windsurf agents.md claude.md skills prompts instructions source unique',
      blocks: [
        {
          type: 'p',
          text: 'La section **Assistants IA** des paramètres du dépôt rassemble les fichiers lus par les assistants de code : `AGENTS.md`, `CLAUDE.md`, `.github/copilot-instructions.md`, `.claude/skills/`…',
        },
        {
          type: 'list',
          items: [
            'Modifiez-les sans quitter Gitsune, ou créez-les depuis des modèles.',
            'Les listes en haut ne montrent que les fichiers d’un assistant (**Tout afficher** par défaut) ou d’un type (instructions, skills, prompts…) ; glissez le séparateur entre la liste et l’éditeur pour les redimensionner.',
            '**Source unique** : `CLAUDE.md` peut importer `AGENTS.md`, pour n’écrire les instructions qu’une fois.',
            '**Correcteur et IA** : les fichiers Markdown sont vérifiés par le correcteur orthographique ; « Rédiger avec l’IA » écrit ou retouche une skill, des instructions, un prompt ou un agent ([Aides IA](#assist)).',
            'Depuis une [source partagée](#hooks) : skills, hooks et instructions déployés en local (exclus de Git) ou partagés (commités). Les instructions forment un **bloc géré**, mis à jour sans toucher au reste du fichier.',
          ],
        },
      ],
    },
    assist: {
      title: 'Aides IA',
      summary:
        'Messages de commit, revue, explications, conflits et hooks rédigés par Claude, ChatGPT, Gemini, Copilot, un modèle local ou un point d’accès compatible OpenAI.',
      keywords:
        'ia ai mcp serveur écriture outils confirmation autoriser agents agent cloud copilot tâches tasks claude --cloud session claude anthropic openai chatgpt gpt gemini google copilot local lm studio ollama jan llama.cpp hors ligne compatible azure mistral openrouter passerelle clé api modèle message commit revue relire expliquer conflit hook skill correcteur interrupteur',
      blocks: [
        {
          type: 'p',
          text: 'Gitsune peut s’appuyer sur le modèle de votre choix pour rédiger et relire. Rien n’est envoyé tant que le fournisseur n’est pas configuré, ni sans votre demande, et seulement ce qui sert à la demande. Rien n’est jamais commité ni enregistré à votre place : relisez toujours la proposition. Ces fonctions sont désactivées par défaut : l’interrupteur **Fonctions IA** (Réglages › IA) les affiche ; éteint, il masque tout ce qui touche à l’IA. Un administrateur peut les régler pour tout le poste avec la variable d’environnement `GITSUNE_AI` : `off` coupe toutes les fonctions IA (aides, assistant, serveur MCP), `local` ne permet que le modèle local (ni assistant, ni service en ligne) ; Réglages › IA l’indique.',
        },
        { type: 'h', text: 'Fournisseurs (Réglages › IA)' },
        {
          type: 'list',
          items: [
            '**Claude** (Anthropic), **ChatGPT** (OpenAI) et **Gemini** (Google) : avec une clé d’API, facturée à l’usage par le fournisseur et rangée dans le trousseau du système. Trois modèles chacun, du plus rapide au plus capable, avec leur prix.',
            '**GitHub Copilot** : par GitHub Copilot CLI, à installer, puis **Se connecter** : Gitsune affiche un code à usage unique, déjà copié, et ouvre la page de GitHub où le coller (`copilot login --device-code` dans un terminal revient au même) ; une session de GitHub CLI (`gh`) convient aussi. Le réglage **Connexion** indique le compte que la CLI utilisera (`@identifiant`, session `gh` ou variable d’environnement `GH_TOKEN`…), lu sur la machine sans requête ; **Changer de compte** relance la connexion. Les demandes comptent dans l’abonnement Copilot, personnel ou d’entreprise. Le modèle n’a accès à aucun outil : il ne lit ni ne modifie rien sur la machine.',
            '**Modèle local** : un modèle qui tourne sur votre machine (ou votre réseau) avec **LM Studio**, **Ollama**, **Jan**, **llama.cpp** ou tout serveur compatible avec l’API d’OpenAI. Rien ne quitte la machine et aucune clé n’est nécessaire : choisissez le serveur (son adresse est remplie), démarrez-le, puis un modèle parmi ceux qu’il propose (**Tester** relit la liste). Plus lent et moins précis qu’un modèle en ligne : Gitsune lui envoie un diff plus court ; prévoyez une fenêtre de contexte d’au moins 8 000 jetons dans le serveur.',
            '**Point d’accès compatible OpenAI** : un service en ligne qui parle l’API « Chat Completions » d’OpenAI (**Azure OpenAI**, **Mistral**, **OpenRouter**, une passerelle d’entreprise…), avec votre clé personnelle. Saisissez son adresse et la clé (rangée dans le trousseau du système), puis **Tester** : la liste de ses modèles vérifie l’adresse et la clé ; choisissez-en un ou saisissez son nom. La demande part vers cette adresse : les prix et la conservation des données sont ceux de ce fournisseur.',
          ],
        },
        { type: 'h', text: 'Serveur MCP (assistants de code)' },
        {
          type: 'p',
          text: 'Réglages › IA › **Serveur MCP de Gitsune** (désactivé par défaut) : Claude Code, GitHub Copilot, VS Code ou Cursor peuvent alors consulter les dépôts connus de Gitsune — récents et espaces de travail, sous les noms et étiquettes que vous leur avez donnés — ainsi que leur état, leurs branches et leurs derniers commits. En lecture seule, et seulement ces dépôts. La commande ou le fichier à copier pour chaque assistant est donné sous l’interrupteur ; désactiver les fonctions IA coupe aussi le serveur. **Outils d’écriture** (second interrupteur, coupé par défaut) : l’assistant peut aussi demander de créer une branche, d’extraire, de committer, de remiser, de récupérer, de tirer, de pousser ou d’ouvrir un dépôt. Gitsune, qui doit être ouvert, affiche chaque demande (assistant, dépôt, opération, message) : rien n’est fait sans **Autoriser** ; l’opération passe ensuite par Gitsune comme si vous l’aviez lancée (verrou, notifications), et l’assistant reçoit ce que vous avez vu.',
        },
        { type: 'h', text: 'Agents cloud (bouton Agents de la barre d’outils)' },
        {
          type: 'list',
          items: [
            '**GitHub Copilot** : les tâches confiées à l’agent cloud sur ce dépôt (état, branche, pull request, sessions avec leur prompt, leur modèle et leur consommation), relues toutes les 30 s tant qu’une tâche avance. **Nouvelle tâche** la lui confie : prompt, branche de base, modèle, agent personnalisé (`.github/agents`), pull request à la fin. API GitHub en préversion : un jeton à granularité fine avec la permission « Agent tasks » peut être nécessaire.',
            '**Claude Code** : les sessions cloud retrouvées dans les commits récents (ligne `Claude-Session:`), avec leur branche, leur PR et un lien vers claude.ai — aucune API ne les liste, leur état se suit sur claude.ai. **Nouvelle tâche** › Claude Code ouvre un terminal sur le dépôt et lance `claude --cloud` : la session part de la branche courante telle qu’elle est sur GitHub (poussez-la d’abord).',
          ],
        },
        { type: 'h', text: 'Ce que l’IA peut faire' },
        {
          type: 'list',
          items: [
            '**Message de commit** : bouton ✦ du résumé, d’après le diff indexé et le style des derniers commits ([Modifications et commits](#changes)).',
            '**Revue avant commit** : bouton loupe de la zone de commit ; les remarques (bugs, secrets, restes de débogage…) s’affichent dans une fenêtre, sans rien modifier.',
            '**Revue d’une pull request** : « Relire la PR avec l’IA » dans la vue de relecture ; remarques à leur ligne, à reprendre dans sa revue ([Pull requests et issues](#pullRequests)).',
            '**Expliquer un commit** : bouton ✦ des détails d’un commit, ou clic droit dans le graphe ; l’explication reste affichée pendant la session.',
            '**Expliquer une branche** : clic droit sur une branche ; l’IA décrit son but, ses changements et son état par rapport à la branche principale, d’après ses commits et son diff depuis l’ancêtre commun.',
            '**Conflits** : « Proposer avec l’IA » dans l’[assistant de conflits](#conflicts) ajoute un choix **IA** à chaque conflit, avec son explication.',
            '**Hooks** : « Rédiger avec l’IA » dans l’éditeur d’un [hook global](#hooks).',
            '**Skills** : Réglages › Skills pour vos skills personnelles (`~/.claude/skills`, `~/.copilot/skills`, `~/.agents/skills`, valables dans tous les dépôts), paramètres du dépôt › [Assistants IA](#ai) pour celles d’un dépôt. Correcteur orthographique, aperçu Markdown et « Rédiger avec l’IA ».',
          ],
        },
        {
          type: 'tip',
          text: 'Un diff trop long n’est envoyé qu’en partie : les fichiers résumés (verrous, fichiers minifiés, au-delà de la limite) sont signalés.',
        },
      ],
    },
    assistant: {
      title: 'Assistant (agents de code)',
      summary:
        'Un fil de discussion avec GitHub Copilot CLI ou Claude Code, sur votre poste, dans un worktree créé pour lui : outils, plan, autorisations et historique par dépôt.',
      keywords:
        'assistant agent agents copilot cli claude code acp fil discussion conversation worktree branche autorisation permission outil plan skill skills historique local tâche',
      blocks: [
        {
          type: 'p',
          text: 'Bouton ✦ à droite de la barre d’outils ({key:assistant}), avec les fonctions IA activées (Réglages › IA). L’agent tourne sur votre poste, avec sa propre connexion : Gitsune ne lui confie ni jeton ni clé, et l’historique des fils reste sur ce poste, par dépôt.',
        },
        { type: 'h', text: 'Agents pris en charge' },
        {
          type: 'list',
          items: [
            '**GitHub Copilot CLI** (`copilot`), piloté par le protocole ACP : installez-le (`npm install -g @github/copilot`), puis connectez-vous une fois avec `copilot login`. Les demandes comptent dans l’abonnement Copilot.',
            '**Claude Code** (`claude`) : installez-le depuis claude.com/claude-code, puis lancez `claude` une fois dans un terminal pour vous connecter (abonnement Claude ou clé d’API).',
            'L’accueil du panneau indique les agents trouvés et leur version ; **Relire** les cherche à nouveau après une installation.',
          ],
        },
        { type: 'h', text: 'Un fil' },
        {
          type: 'steps',
          items: [
            'Choisissez l’agent et décrivez la tâche ; une suggestion de l’accueil remplit la zone de saisie. Entrée envoie, Maj+Entrée va à la ligne.',
            '**Worktree** (coché par défaut) : Gitsune crée une branche `assistant/…` depuis la HEAD et son worktree à côté du dépôt (`<dépôt>.worktrees/assistant-…`). L’agent y travaille : votre copie de travail ne bouge pas. Décoché, il travaille directement dans le dépôt.',
            'Le fil montre sa réflexion, son plan, chaque outil (lecture, recherche, commande, modification avec son diff) et sa réponse en Markdown.',
            '**Autorisation demandée** : avant une commande ou une modification, l’agent attend votre choix (Autoriser, Toujours autoriser, Refuser), diff à l’appui. Le bouton carré interrompt le tour en cours.',
            '**Autorisations** (liste à côté de la pièce de puzzle, pour le fil affiché et les suivants) : **Demander à chaque fois** (par défaut) ; **Accepter les modifications** : lectures, recherches et modifications de fichiers accordées d’office, mais les commandes, les suppressions et les accès au web vous sont toujours demandés ; **Tout autoriser** : plus aucune demande, commandes comprises (à réserver à un fil dans un worktree). Une autorisation accordée d’office reste dans le fil (« Autorisé d’office ») ; changer de mode répond aussi à la demande en attente qu’il couvre.',
            '**Travail de l’agent**, à la fin d’un tour : fichiers modifiés et commits du worktree. **Voir les modifications** ouvre le worktree dans un onglet (ou compare la branche à son départ), **Committer** l’ouvre avec le message prérempli du titre du fil (rien n’est commité sans vous), **Créer la PR** pousse la branche et ouvre la création de la pull request, **Abandonner** supprime le fil, le worktree et la branche.',
          ],
        },
        {
          type: 'p',
          text: '**Skills** : tapez `/` dans la saisie (`/setup-extension Paiements`) — nom, portée et description, ↑ ↓ puis Entrée — ou passez par le bouton pièce de puzzle pour joindre une skill à la demande — skills du dépôt ou personnelles (Claude, Copilot, Agents), déployées par Gitsune ou à la main. L’agent lit son `SKILL.md` avant de commencer, quel que soit l’agent choisi.',
        },
        {
          type: 'p',
          text: '**Historique** : le bouton horloge liste les fils du dépôt. Un fil reprend la session de l’agent au message suivant, même après un redémarrage de Gitsune. **Supprimer le fil** efface son historique ; la case proposée retire aussi son worktree, et sa branche si l’agent n’y a rien commité.',
        },
        {
          type: 'tip',
          text: 'L’agent agit sur votre poste avec vos droits : lisez chaque demande d’autorisation, surtout les commandes. Le worktree limite ce qu’il touche dans le dépôt, pas sur le reste de la machine. Les mots de passe, jetons et clés reconnus dans vos messages sont masqués avant l’envoi (pastille « Secrets masqués ») et ne sont jamais écrits dans l’historique. Sans worktree, le dépôt est tenu pendant que l’agent travaille (« Travail de l’assistant ») : vos opérations attendent la fin du tour, sauf celles que l’agent demande lui-même par le serveur MCP, après votre accord.',
        },
      ],
    },
    files: {
      title: 'Fichiers et LFS',
      summary: '.gitignore, .gitattributes et gros fichiers avec Git LFS.',
      keywords:
        'gitignore ignorer gitattributes eol fins de ligne lfs gros fichiers binaires pointeur',
      blocks: [
        {
          type: 'list',
          items: [
            '**.gitignore** : éditeur avec modèles et aperçu des fichiers concernés, qui remplissent la fenêtre ; la poignée entre les deux règle leur partage (aussi pour .gitattributes, double-clic : taille par défaut). Clic droit sur un fichier modifié : l’ignorer, lui, son extension ou son dossier.',
            '**.gitattributes** : fins de ligne, fichiers binaires, diff, filtres ; éditeur guidé dans les paramètres du dépôt.',
            '**Git LFS** : les gros fichiers binaires sont stockés à part, le dépôt ne garde qu’un pointeur. La section **LFS** gère les motifs suivis, l’installation des filtres, le téléchargement des contenus et la conversion des fichiers déjà commités.',
          ],
        },
        {
          type: 'code',
          title: '.gitattributes',
          code: '*.psd filter=lfs diff=lfs merge=lfs -text\n*.sh text eol=lf',
        },
        {
          type: 'tip',
          text: 'LFS utilise le Git embarqué des installateurs (ou `git-lfs` installé sur le système). Sans lui, les motifs restent modifiables mais les transferts sont désactivés.',
        },
      ],
    },
    tools: {
      title: 'Liens, terminaux et commandes',
      summary:
        '« Ouvrir avec… » des hébergeurs, URL copiée, terminaux, scripts de package.json, fichiers de script et commandes personnalisées.',
      keywords:
        'lien liens profonds jump list barre des tâches dock macos menu démarrer clic droit gitsune baku blame historique message clonage ouvrir avec x-github-client git-client presse-papier url terminal administrateur commande dossier terminaux powershell pwsh visual studio developer vswhere invite de commandes cmd git bash wsl iterm scripts package.json npm pnpm yarn bun fichiers de script ps1 cmd bat sh mjs node python sous-dossiers monorepo commandes personnalisées exécuter masquer cacher administrateur élévation sudo uac',
      blocks: [
        {
          type: 'list',
          items: [
            '**Liens de clonage** : les boutons « Ouvrir avec… » des hébergeurs (GitHub Desktop, Azure DevOps…) ouvrent le dialogue de clone prérempli. À activer dans Réglages › Git.',
            '**Presse-papier** : une URL de dépôt copiée (lien, page du dépôt, commande `git clone`) est reprise à l’ouverture du dialogue de clone.',
            '**Liens `gitsune://`** : les autres applications de la suite (Baku) ouvrent Gitsune à un endroit précis : un dépôt, l’historique d’un fichier, un commit, le blame d’une ligne, une branche, ou le message de commit prérempli. Le dépôt doit exister sur ce poste (chemin absolu) et les paramètres sont vérifiés ; un dépôt que Gitsune ne connaît pas encore (ni onglet, ni récent, ni espace de travail) ne s’ouvre qu’après confirmation, et un dossier réseau inconnu est refusé ; extraire ou créer une branche se confirme, et un message prérempli n’est jamais commité d’office. Ce protocole reste associé même si les liens de clonage sont désactivés.',
            '**Jump List** (Windows) : clic droit sur l’icône de Gitsune dans la barre des tâches ou le menu Démarrer : dépôts épinglés et récents, espaces de travail (montrés et dépliés sur l’accueil), et les tâches Ouvrir un dépôt, Clone, Créer un dépôt et Mon travail. Gitsune ouvert ou non, l’entrée y mène directement. Une entrée retirée de la liste (« Supprimer de cette liste ») n’y revient plus : désactiver puis réactiver le réglage (Réglages › Apparence) la fait revenir. **Sous macOS**, les mêmes entrées sont dans le menu du **Dock** (clic droit sur l’icône), tant que Gitsune est ouvert (réglage « Menu du Dock »).',
          ],
        },
        { type: 'h', text: 'Terminaux' },
        {
          type: 'list',
          items: [
            '**Terminal** dans le dépôt : {key:terminal}, ou le bouton de la barre d’outils. Sa flèche (ou un clic droit) propose les autres terminaux installés : PowerShell 7, Windows PowerShell, invite de commandes, Git Bash, WSL et, pour chaque Visual Studio trouvé (vswhere), **Developer PowerShell** et l’invite de commandes développeur ; iTerm sous macOS, les terminaux installés sous Linux ; et l’ouverture en administrateur sous Windows.',
            '**Réglages › Terminal** : le terminal ouvert par le bouton et le raccourci, par exemple Developer PowerShell pour un projet qui compile du C++ ou du Rust avec MSVC et CMake.',
          ],
        },
        {
          type: 'p',
          text: 'Pour un terminal non détecté, gardez « Terminal par défaut » et renseignez sa commande (Réglages › Terminal) ; `{path}` y est remplacé par le dossier du dépôt :',
        },
        { type: 'code', title: 'Commande du terminal', code: 'wezterm start --cwd {path}' },
        { type: 'h', text: 'Scripts et commandes' },
        {
          type: 'list',
          items: [
            'Le bouton **Commandes** (▶) de la barre d’outils liste les scripts des `package.json` du dépôt, ses fichiers de script et vos commandes personnalisées ; la palette ({key:palette}) les propose aussi. Chacun s’exécute dans un nouveau terminal qui reste ouvert : dans le dossier de son `package.json` ou de son fichier, sinon dans celui du dépôt.',
            '**Scripts de package.json** : lancés avec le gestionnaire de paquets du projet (npm, pnpm, Yarn ou Bun, d’après `packageManager` ou le fichier de verrouillage). Ils viennent du dépôt : la première exécution d’un script demande une confirmation du système qui montre sa commande, et à nouveau si elle change. Paramètres du dépôt › Commandes : le terminal où ils s’exécutent (Developer PowerShell…).',
            '**Fichiers de script** : `.ps1` (PowerShell), `.cmd` et `.bat` (Windows), `.sh` (bash), `.mjs`, `.cjs` et `.js` (Node) et `.py` (Python), lancés par leur interpréteur ; les `.js` et `.py` seulement à la racine ou dans un dossier `scripts`, `tools`, `bin` ou `ci`, sans les fichiers de configuration (`*.config.mjs`), de tests ni les modèles. Le premier lancement montre le début du fichier dans une confirmation du système, à nouveau s’il change. La stratégie d’exécution de PowerShell s’applique : Gitsune ne la contourne pas.',
            '**Où exécuter un script** (paramètres du dépôt › Commandes, liste de chaque script) : **Automatique** choisit le shell qui convient à son type (PowerShell, 7 s’il est installé, pour un `.ps1` ; cmd pour un `.cmd` ou un `.bat`), sinon le profil des scripts du dépôt ; depuis le Developer PowerShell d’une installation de Visual Studio, un `.cmd` passe dans son Developer Command Prompt. Choisissez un autre profil pour un script qui en a besoin, par exemple le **Developer PowerShell** de Visual Studio ; il s’affiche en face du script dans le menu Commandes.',
            '**Sous-dossiers** (paramètres du dépôt › Commandes, désactivé par défaut) : les `package.json` et fichiers de script sont aussi cherchés dans les sous-dossiers, jusqu’à 6 niveaux, sans les fichiers ignorés par `.gitignore`, `node_modules`, les dossiers cachés ni les sous-modules. Pratique pour un monorepo : plusieurs `package.json` deviennent un sous-menu par dossier.',
            '**Commandes personnalisées** : un script de plusieurs lignes (variables d’environnement, nettoyage, compilation…), pour tous les dépôts (Réglages › Terminal) ou un seul (paramètres du dépôt › Commandes), exécuté par le shell du terminal choisi : PowerShell, invite de commandes ou `sh`. Chaque script nouveau ou modifié est confirmé par une fenêtre du système : Gitsune ne lance que ce que vous avez approuvé.',
            '**Masquer ou élever** (paramètres du dépôt › Commandes, et Réglages › Terminal pour les commandes de tous les dépôts) : en face de chaque script trouvé et de chaque commande, l’**œil** la retire du menu Commandes et de la palette (elle reste dans la liste, estompée, pour la réafficher) et le **bouclier** l’exécute **en administrateur** : invite de contrôle de compte sous Windows, `sudo` sous macOS et Linux (votre mot de passe est demandé dans le terminal). Dans le menu, un bouclier signale ces entrées. Passer une commande personnalisée en administrateur la fait confirmer à nouveau par une fenêtre du système.',
          ],
        },
        {
          type: 'code',
          title: 'Commande personnalisée (PowerShell)',
          code: '$env:CMAKE = "C:\\Program Files\\Microsoft Visual Studio\\18\\Professional\\Common7\\IDE\\CommonExtensions\\Microsoft\\CMake\\CMake\\bin\\cmake.exe"\n$env:LIBCLANG_PATH = "C:\\Program Files\\LLVM\\bin"\ncargo clean -p whisper-rs-sys --release\nnpm run app:build',
        },
        {
          type: 'code',
          title: 'Liens gitsune:// (paramètres encodés)',
          code: 'gitsune://open?repo=<dépôt>\ngitsune://history?repo=<dépôt>&path=<fichier>\ngitsune://commit?repo=<dépôt>&sha=<commit>\ngitsune://blame?repo=<dépôt>&path=<fichier>&line=<ligne>\ngitsune://branch?repo=<dépôt>&name=<branche>&create=1\ngitsune://commit-message?repo=<dépôt>&message=<message>\ngitsune://workspace?path=<dossier>\ngitsune://command?id=open-folder|clone|init|my-work',
        },
      ],
    },
    settings: {
      title: 'Réglages de l’application',
      summary:
        'Thèmes, langue, densité, orthographe, notifications, transfert vers une autre machine.',
      keywords:
        'réglages thème sombre clair contraste élevé accessibilité zoom taille interface agrandir texte accent densité police langue orthographe ia claude clé api notifications journal gravatar avatars animations règles communes espace de travail transfert export import exporter importer sauvegarde nouvelle machine changer d’ordinateur migrer affichage allégé lent saccades bureau à distance rdp machine virtuelle carte graphique',
      blocks: [
        {
          type: 'p',
          text: 'Réglages : {key:settings}, ou la roue dentée de la barre d’onglets.',
        },
        {
          type: 'list',
          items: [
            '**Apparence** : langue, thèmes sombres et clairs (Gitsune, Darcula, One Dark, Nord, Solarized, GitHub…), deux thèmes à **contraste élevé** pour l’accessibilité (texte très lisible, bordures et focus clavier marqués), pris automatiquement quand le système demande un contraste élevé (réglage **Contraste élevé du système**) ; avec un thème de contraste de Windows, Gitsune reprend ses couleurs (fond, texte, sélection) tout en gardant celles des différences, de la syntaxe et des branches, couleur d’accent (celle de l’icône dans les thèmes Gitsune, celle du thème ailleurs, imposée en contraste élevé), **taille de l’interface** (en %, ou **Système** : la taille du texte réglée dans Windows ou GNOME ; {key:zoomIn}, {key:zoomReset} pour revenir à 100 %), densité, police du code, icônes de fichiers, animations, **panneau des détails** à droite ou en bas (avec le diff, comme Fork). **Affichage allégé** : sans flou, grandes ombres ni animations, pour rester fluide quand tout est dessiné par le processeur ; **Automatique** l’active sans carte graphique (machine virtuelle, serveur Windows) ou dans une session Bureau à distance, **Activé** et **Désactivé** le forcent ; la description du réglage dit ce qui a été détecté.',
            '**Étiquettes** : créez, renommez et colorez les étiquettes qui classent vos dépôts (accueil, ouverture rapide, onglets). Étiquettes, noms donnés aux onglets et dépôts récents sont enregistrés dans un fichier de configuration et dans chaque dépôt (`.git/gitsune`) : ils suivent un dossier déplacé et survivent à une réinstallation.',
            '**Orthographe** : langues vérifiées dans les messages de commit, dictionnaire personnel.',
            '**IA** : interrupteur **Fonctions IA** (tout masquer), fournisseur (Claude, ChatGPT, Gemini, GitHub Copilot, modèle local ou point d’accès compatible OpenAI), modèle et clé d’API (ou adresse du serveur local, ou du point d’accès), rangée dans le trousseau du système ([Aides IA](#assist)).',
            '**Skills** : vos skills personnelles, lues par Claude Code et GitHub Copilot dans tous les dépôts ; celles d’une source partagée sont en lecture seule.',
            '**Git** : identité, pull, fetch automatique, clonage, liens, espaces de travail ; terminal et commandes de tous les dépôts dans **Terminal**. Une nouvelle commande du terminal, une commande personnalisée ou un nouvel outil de fusion se confirme dans une fenêtre du système (Gitsune ne lance que les programmes ainsi autorisés). « Ouvrir le fichier » ne lance jamais un programme ou un script du dépôt : Gitsune propose de le montrer dans son dossier. **Moteur Git** : les transferts (clonage, fetch, pull) peuvent passer par le Git externe du système ou embarqué, plus rapide sur un gros dépôt (deltas résolus sur tous les cœurs, extraction en parallèle) ; le reste reste au moteur embarqué.',
            '**Règles communes** : branches protégées et masquées, convention des messages… pour tous les dépôts ou ceux d’un espace de travail ([Paramètres du dépôt](#repoSettings)).',
            '**Liens et tickets** : références cliquables vers Jira, Linear…, et connecteur Jira facultatif (titre, statut, assigné des tickets) ([Pull requests et issues](#pullRequests)).',
            '**Transfert** : pour changer de machine, **Exporter…** enregistre un fichier avec les parties cochées (préférences, comptes, espace de travail, paramètres des dépôts, hooks et sources), sans aucun secret : jetons, phrases de passe et clés d’API restent dans le trousseau. Sur l’autre machine, **Choisir un fichier…** montre son contenu et les **dossiers** à faire correspondre (dossier personnel, espaces de travail…), modifiables ; l’import ajoute comptes, dépôts, étiquettes et espaces à ceux qui existent, remplace préférences et paramètres, puis propose de **recloner** les dépôts absents, qui retrouvent leurs paramètres et leurs onglets. Outil de fusion et commande du terminal restent de côté d’un système à l’autre ; saisissez ensuite les jetons des comptes ajoutés. Ce qui lance du code (hooks globaux, sources partagées, terminal, outil de fusion, programme de signature, adresse d’une IA locale distante) est listé **À vérifier avant l’import** et attend votre confirmation ; les sources importées proposent leurs mises à jour sans les appliquer d’office. Les identifiants inclus dans l’adresse d’un remote (`https://moi:jeton@…`) ne sont jamais exportés.',
            '**À propos** : version et **mises à jour**, journal de l’application, raccourcis, et l’option « Afficher les nouveautés après une mise à jour ».',
          ],
        },
        {
          type: 'tip',
          text: 'La **cloche** de la barre d’onglets garde l’historique des notifications (erreurs comprises, avec le dépôt concerné).',
        },
      ],
    },
    shortcuts: {
      title: 'Raccourcis clavier',
      summary: 'Toutes les touches, adaptées à votre système.',
      keywords: 'clavier touches raccourci ctrl cmd f1',
      blocks: [
        {
          type: 'p',
          text: 'Sur macOS, Ctrl devient ⌘. Les raccourcis sont aussi listés dans Réglages › À propos.',
        },
        { type: 'shortcuts' },
      ],
    },
    releases: {
      title: 'Notes de version',
      summary: 'Les changements de chaque version de Gitsune.',
      keywords:
        'notes de version nouveautés changelog mise à jour corrections installer télécharger bestiaire signature préversion',
      blocks: [
        {
          type: 'p',
          text: 'Après une mise à jour, Gitsune ouvre ces notes une fois. **Fermer** les garde pour la prochaine mise à jour ; **Fermer et ne plus montrer** les désactive : réactivez-les dans Réglages › À propos, « Afficher les nouveautés après une mise à jour ».',
        },
        {
          type: 'p',
          text: '**Mises à jour** : au lancement puis toutes les 6 heures, Gitsune regarde si une version plus récente est publiée dans les **releases GitHub** du dépôt, avec un paquet pour votre système (chaque système est compilé à part : la version est proposée dès que le sien est publié) ; une pastille « Version x.y.z » apparaît alors dans la barre d’onglets. Elle ouvre les notes des versions apportées, dans votre langue, et **Télécharger** : vous continuez à travailler, et la version n’est gardée que si sa signature est celle de Gitsune. **Redémarrer et installer** la met ensuite en place et relance Gitsune (un paquet Linux `.deb` ou `.rpm` demande le mot de passe administrateur). **Ignorer cette version** ne la signale plus. Recherche manuelle, recherche automatique et préversions : Réglages › À propos. Une préversion installée (`0.5.0-beta.1`) reçoit toujours les suivantes de la même version, puis la version finale.',
        },
        { type: 'releases' },
      ],
    },
  },
  releases: {
    installed: 'Installée',
    isNew: 'Nouveau',
    note: '',
    untranslated: 'Pas encore traduite : texte d’origine en anglais.',
    empty: 'Pas encore de notes de version.',
    sections: {
      '✨': 'Nouveautés',
      '🐛': 'Corrections',
      '⚡': 'Performances',
      '♻️': 'Refonte du code',
      '📚': 'Documentation',
      '📦': 'Build et dépendances',
    },
  },
  whatsNew: {
    title: 'Nouveautés de Gitsune {version}',
    hint: 'Ces notes restent dans l’aide ({key:help}), « Notes de version ».',
    close: 'Fermer',
    closeForever: 'Fermer et ne plus montrer',
    closeTitle: 'Les notes de la prochaine version s’afficheront après sa mise à jour',
    closeForeverTitle:
      'Ne plus afficher les nouveautés après les mises à jour (réactivable dans Réglages › À propos)',
  },
};
