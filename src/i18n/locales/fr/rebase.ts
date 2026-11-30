/** Rebase interactif : réordonner, renommer, fusionner ou supprimer des commits. */
export const rebase = {
  title: 'Rebase interactif',
  menu: 'Rebase interactif à partir d’ici…',
  palette: 'Rebase interactif des derniers commits…',
  subtitle: {
    one: '{count} commit de {branch}, rejoué sur {base}. Du plus récent (en haut) au plus ancien.',
    other:
      '{count} commits de {branch}, rejoués sur {base}. Du plus récent (en haut) au plus ancien.',
  },
  root: 'le début de l’historique',
  actions: {
    pick: 'Garder',
    reword: 'Renommer',
    squash: 'Fusionner (squash)',
    fixup: 'Fusionner sans message (fixup)',
    drop: 'Supprimer',
  },
  action: 'Que faire de ce commit',
  message: 'Message du commit',
  drag: 'Glisser pour déplacer',
  moveUp: 'Monter (plus récent)',
  moveDown: 'Descendre (plus ancien)',
  pushed: 'Déjà poussé',
  pushedWarning: {
    one: '{count} commit est déjà poussé : le réécrire demandera un push forcé (force-with-lease).',
    other:
      '{count} commits sont déjà poussés : les réécrire demandera un push forcé (force-with-lease).',
  },
  orphan: 'Aucun commit gardé plus ancien où le fondre : gardez ou déplacez un commit en dessous.',
  conflict:
    'Le commit {sha} « {summary} » ne s’applique plus à sa nouvelle place. Rien n’a été modifié : changez l’ordre ou les actions.',
  keys: 'p r s f d : action · Alt+↑/↓ : déplacer',
  safety:
    'Calculé sans toucher à la branche : tout est appliqué d’un coup, ou rien en cas de conflit. ORIG_HEAD garde l’ancienne version.',
  apply: 'Appliquer',
  done: {
    one: 'Rebase interactif terminé : {count} commit réécrit',
    other: 'Rebase interactif terminé : {count} commits réécrits',
  },
  forcePush:
    'Des commits déjà poussés ont été réécrits : le prochain push devra être forcé (force-with-lease).',
  undoHint: 'L’ancienne version reste accessible par ORIG_HEAD.',
  unchanged: 'Rien à réécrire : ordre et messages identiques.',
  failed: 'Rebase interactif impossible',
};
