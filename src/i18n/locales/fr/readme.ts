/** README d'un dépôt : rendu, liens, commandes exécutables. */
export const readme = {
  palette: 'Afficher le README',
  none: 'Ce dépôt n’a pas de README.',
  truncated: 'Fichier coupé : seul le premier mégaoctet est affiché.',
  backToReadme: 'README',
  refresh: 'Relire',
  openFile: 'Ouvrir le fichier',
  close: 'Fermer',
  copy: 'Copier',
  run: 'Exécuter',
  runHint: 'Exécuter dans un terminal, à la racine du dépôt (après confirmation)',
  runTitle: 'Exécuter une commande du README',
  runLead:
    'Commande tirée de {file}, à exécuter dans un terminal ouvert à la racine du dépôt. Vous pouvez la modifier avant de la lancer.',
  runConfirm: 'Exécuter…',
  placeholders: 'Valeurs à remplacer avant d’exécuter : {values}.',
  terminal: 'Terminal',
  defaultTerminal: 'Terminal par défaut',
  otherShell:
    'Ce bloc est écrit pour {language} : dans un autre shell, certaines lignes peuvent ne pas fonctionner.',
  trust:
    'Shell attendu : {shell}. Cette commande vient du dépôt : Gitsune en montrera le texte exact dans une confirmation du système avant de l’exécuter.',
  shells: {
    posix: 'sh / bash',
    powershell: 'PowerShell',
    cmd: 'Invite de commandes (cmd)',
  },
  started: 'Commande lancée dans un terminal',
  failed: 'Exécution impossible',
  afterClone: 'Afficher le README après un clonage',
  afterCloneHint:
    'Le dépôt cloné s’ouvre sur son README (rendu comme sur l’hébergeur), s’il en a un.',
};
