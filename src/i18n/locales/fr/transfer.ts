/** Réglages › Transfert : export et import des réglages (changement de machine). */
export const transfer = {
  section: 'Transfert',
  lead: 'Emportez vos réglages sur une autre machine : un fichier reprend vos préférences, vos comptes, vos dépôts et leur organisation. À l’import, Gitsune adapte les chemins et propose de recloner les dépôts absents.',
  secrets:
    'Aucun secret n’est exporté : jetons, phrases de passe et clés d’API restent dans le trousseau du système, à saisir de nouveau après l’import.',
  parts: {
    preferences: {
      title: 'Préférences',
      desc: 'Apparence, langue, Git, IA, orthographe, liens de tickets, disposition des panneaux.',
    },
    accounts: {
      title: 'Comptes',
      desc: 'Hébergeurs, identifiants et comptes choisis par dépôt, sans les jetons.',
    },
    workspace: {
      title: 'Espace de travail',
      desc: 'Dépôts connus et leurs remotes, onglets et groupes, noms, étiquettes, espaces de travail.',
    },
    repoSettings: {
      title: 'Paramètres des dépôts',
      desc: 'Paramètres propres à chaque dépôt, règles communes et des espaces de travail.',
    },
    hooks: {
      title: 'Hooks et sources',
      desc: 'Hooks globaux (scripts compris) et sources partagées.',
    },
  },
  counts: {
    preferences: { one: '{count} réglage', other: '{count} réglages' },
    accounts: { one: '{count} compte', other: '{count} comptes' },
    workspace: { one: '{count} dépôt', other: '{count} dépôts' },
    repoSettings: { one: '{count} niveau de règles', other: '{count} niveaux de règles' },
    hooks: { one: '{count} hook ou source', other: '{count} hooks ou sources' },
  },
  exportTitle: 'Exporter',
  exportDesc: 'Choisissez ce que le fichier emporte.',
  export: 'Exporter…',
  exporting: 'Export…',
  exportDialog: 'Exporter les réglages de Gitsune',
  exported: 'Réglages exportés',
  exportFailed: 'Export des réglages impossible',
  importTitle: 'Importer',
  importDesc:
    'Les comptes, dépôts, étiquettes et espaces s’ajoutent à ceux de cette machine ; les préférences et les paramètres importés remplacent les actuels.',
  choose: 'Choisir un fichier…',
  importDialog: 'Importer des réglages de Gitsune',
  readFailed: 'Lecture du fichier impossible',
  invalid: 'Ce fichier n’est pas un export de réglages de Gitsune.',
  newer:
    'Ce fichier vient d’une version plus récente de Gitsune : mettez Gitsune à jour pour l’importer.',
  origin: 'Exporté le {date} · {platform} · Gitsune {version}',
  platforms: { windows: 'Windows', macos: 'macOS', linux: 'Linux' },
  folders: 'Dossiers',
  foldersDesc:
    'Où retrouver, sur cette machine, les dossiers de l’autre : chaque chemin est réécrit d’après le dossier le plus précis.',
  home: 'Dossier personnel',
  runnable: {
    title: 'À vérifier avant l’import',
    desc: 'Ce fichier installe du code ou des programmes que Gitsune lancera. Importez-le seulement s’il vient d’une personne de confiance.',
    hook: 'Hook global',
    hooksDir: 'Dossier des hooks',
    source: 'Source partagée',
    terminal: 'Commande du terminal',
    mergeTool: 'Outil de fusion',
    aiUrl: 'Adresse de l’IA locale',
    aiCompatibleUrl: 'Point d’accès d’IA compatible OpenAI',
    signing: 'Programme de signature',
    showScript: 'Voir le script',
    confirm: 'J’ai vérifié ces éléments',
  },
  importAction: 'Importer',
  importing: 'Import…',
  cancel: 'Annuler',
  imported: 'Réglages importés',
  report: {
    title: 'Import terminé',
    accountsAdded: {
      one: '{count} compte ajouté : saisissez son jeton dans Réglages › Comptes.',
      other: '{count} comptes ajoutés : saisissez leurs jetons dans Réglages › Comptes.',
    },
    accountsKept: { one: '{count} compte déjà présent', other: '{count} comptes déjà présents' },
    repoSettings: {
      one: 'Paramètres de {count} dépôt appliqués',
      other: 'Paramètres de {count} dépôts appliqués',
    },
    sources: {
      one: '{count} source partagée ajoutée',
      other: '{count} sources partagées ajoutées',
    },
    hooks: { one: '{count} hook global écrit', other: '{count} hooks globaux écrits' },
    skipped: 'Laissés de côté (propres à l’autre système) : {items}.',
    skippedItems: {
      mergeTool: 'outil de fusion',
      terminalCommand: 'commande du terminal',
      terminalProfile: 'terminal choisi',
      scriptProfiles: 'terminal des scripts',
    },
    openAccounts: 'Ouvrir les comptes',
    errors: 'Non importé',
    missingTitle: 'Dépôts absents de cette machine',
    missingDesc:
      'Gitsune peut les recloner depuis leur remote, à leur nouvel emplacement, puis leur rendre leurs paramètres et leurs onglets.',
    clone: { one: 'Cloner {count} dépôt', other: 'Cloner {count} dépôts' },
    cloning: 'Clonage…',
    cloned: { one: '{count} dépôt cloné', other: '{count} dépôts clonés' },
    allPresent: 'Tous les dépôts sont présents sur cette machine.',
  },
};
