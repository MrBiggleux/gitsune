/** Vue « Agents » : tâches de l'agent cloud de Copilot, sessions de Claude Code. */
export const agents = {
  title: 'Agents',
  toolbarTitle: 'Agents cloud : tâches GitHub Copilot et sessions Claude Code',
  back: 'Retour au graphe',
  new: 'Nouvelle tâche',
  refresh: 'Actualiser',
  loading: 'Chargement…',
  start: 'Démarrer',
  prompt: 'Tâche',
  promptPlaceholder:
    'Décrivez le travail à confier à l’agent : ce qu’il faut faire, où, et comment le vérifier.',
  started: 'Tâche confiée à GitHub Copilot : elle apparaît dans la liste.',
  claudeStarted: 'Session Claude Code lancée dans un terminal : suivez-y sa préparation.',
  claudeDone: 'Commande terminée : vous pouvez fermer cette fenêtre.',
  startFailed: 'Démarrage de la tâche impossible',
  detailFailed: 'Lecture de la tâche impossible',
  states: {
    queued: 'En attente',
    in_progress: 'En cours',
    completed: 'Terminée',
    failed: 'Échec',
    idle: 'Inactive',
    waiting_for_user: 'Attend une réponse',
    timed_out: 'Délai dépassé',
    cancelled: 'Annulée',
  },
  copilot: {
    name: 'GitHub Copilot',
    title: 'GitHub Copilot (agent cloud)',
    unsupported:
      'Il faut un remote GitHub et un compte GitHub dans Gitsune (Réglages › Comptes) pour voir et confier des tâches à l’agent cloud de Copilot.',
    empty: 'Aucune tâche confiée à l’agent cloud de Copilot sur ce dépôt.',
    open: 'Sur GitHub',
    session: 'Session {n}',
    usage: '{amount} {unit}',
    base: 'Branche de base',
    model: 'Modèle',
    modelAuto: 'Choix de GitHub',
    customAgent: 'Agent personnalisé',
    customAgentHint: 'nom (.github/agents)',
    createPr: 'Ouvrir une pull request à la fin',
    note: 'L’agent travaille sur GitHub, dans sa propre branche ; la tâche compte dans votre abonnement Copilot. API en préversion : un jeton à granularité fine avec la permission « Agent tasks » peut être nécessaire.',
  },
  claude: {
    name: 'Claude Code',
    title: 'Claude Code (sessions cloud)',
    note: 'Sessions retrouvées dans les commits récents (ligne « Claude-Session: ») : aucune API ne les liste, leur état se suit sur claude.ai.',
    empty: 'Aucune session Claude Code dans les commits récents.',
    open: 'Sur claude.ai',
    commits: {
      one: '{count} commit',
      other: '{count} commits',
    },
    missing:
      'Claude Code (CLI « claude ») est introuvable : installez-le et connectez-le (`claude auth login`) pour lancer une session cloud depuis Gitsune.',
    startNote:
      'Gitsune ouvre un terminal sur le dépôt et lance « claude --cloud » : la session part de la branche « {branch} » telle qu’elle est sur GitHub.',
    unpushed:
      'Cette branche a des commits non poussés (ou pas de branche suivie) : poussez-la d’abord, sinon la session ne les verra pas.',
  },
};
