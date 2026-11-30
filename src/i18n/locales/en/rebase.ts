import type { Messages } from '../../index';

export const rebase: Messages['rebase'] = {
  title: 'Interactive rebase',
  menu: 'Interactive rebase from here…',
  palette: 'Interactive rebase of recent commits…',
  subtitle: {
    one: '{count} commit of {branch}, replayed onto {base}. Newest (top) to oldest.',
    other: '{count} commits of {branch}, replayed onto {base}. Newest (top) to oldest.',
  },
  root: 'the start of history',
  actions: {
    pick: 'Keep',
    reword: 'Reword',
    squash: 'Squash',
    fixup: 'Fixup (discard message)',
    drop: 'Drop',
  },
  action: 'What to do with this commit',
  message: 'Commit message',
  drag: 'Drag to move',
  moveUp: 'Move up (newer)',
  moveDown: 'Move down (older)',
  pushed: 'Already pushed',
  pushedWarning: {
    one: '{count} commit is already pushed: rewriting it will require a force push (force-with-lease).',
    other:
      '{count} commits are already pushed: rewriting them will require a force push (force-with-lease).',
  },
  orphan: 'No older kept commit to meld it into: keep or move a commit below it.',
  conflict:
    'Commit {sha} “{summary}” no longer applies at its new place. Nothing was changed: adjust the order or the actions.',
  keys: 'p r s f d: action · Alt+↑/↓: move',
  safety:
    'Computed without touching the branch: everything is applied at once, or nothing on conflict. ORIG_HEAD keeps the previous version.',
  apply: 'Apply',
  done: {
    one: 'Interactive rebase finished: {count} commit rewritten',
    other: 'Interactive rebase finished: {count} commits rewritten',
  },
  forcePush:
    'Already pushed commits were rewritten: the next push must be forced (force-with-lease).',
  undoHint: 'The previous version remains available as ORIG_HEAD.',
  unchanged: 'Nothing to rewrite: same order and messages.',
  failed: 'Interactive rebase failed',
};
