/** Règles communes et d'espace de travail (hiérarchie : commun → espace → dépôt). */
export const rules = {
  description:
    'Règles partagées par plusieurs dépôts : un processus commun (branches protégées, masquées, convention des messages…) défini une fois. Les listes s’additionnent d’un niveau à l’autre ; pour une valeur simple, le niveau le plus précis l’emporte (dépôt, puis espace de travail, puis commun).',
  level: 'Niveau',
  common: 'Tous les dépôts (commun)',
  commonDesc:
    'S’appliquent à tous les dépôts. Enregistrées dans un fichier de Gitsune que votre configuration Git globale inclut (include dans ~/.gitconfig) : git les lit aussi.',
  workspaceDesc:
    'S’ajoutent aux règles communes pour les dépôts de {path}. Enregistrées dans un fichier de Gitsune que Git inclut pour ce dossier (includeIf dans ~/.gitconfig).',
  noWorkspace:
    'Ajoutez un espace de travail (Réglages › Git) pour définir des règles propres aux dépôts d’un dossier.',
  levelCommon: 'commun',
  levelWorkspace: 'espace : {name}',
  inheritedValue: 'Hérité : {value} ({level})',
  inheritedChip: 'Hérité ({level}) : à modifier à ce niveau',
  noInheritedConvention: 'Aucune convention héritée.',
  blocking: 'bloquante',
  repoInherits: 'Ce dépôt applique aussi les règles communes.',
  repoInheritsWorkspace:
    'Ce dépôt applique aussi les règles communes et celles de l’espace de travail « {name} ».',
  repoAlone:
    'Ce dépôt n’applique que ses propres règles : les règles communes et d’espace de travail sont ignorées.',
  apply: 'Appliquer les règles communes et de l’espace de travail',
  editCommon: 'Règles communes…',
  editWorkspace: 'Règles de « {name} »…',
  ownLanguages: 'Imposer des langues',
  workspaceRules: 'Règles…',
  workspaceRulesTitle: 'Règles propres aux dépôts de cet espace de travail',
  saveFailed: 'Impossible d’enregistrer les règles',
  removeFailed: 'Impossible de retirer les règles de l’espace de travail',
  scope: {
    repo: 'ce dépôt',
    workspace: 'les dépôts de cet espace de travail',
    common: 'tous les dépôts',
  },
};
