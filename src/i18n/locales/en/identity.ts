import type { Messages } from '../../index';

export const identity: Messages['identity'] = {
  name: 'Name',
  email: 'Email address',
  namePlaceholder: 'First Last',
  emailPlaceholder: 'first@example.com',
  invalidEmail: 'Invalid email address.',
  save: 'Save',
  saved: 'Identity saved',
  saveFailed: 'Unable to save the identity',
  globalTitle: 'Global author',
  globalDesc:
    'Name and email of your commits in every repository (git config --global, written to ~/.gitconfig).',
  emailHint: 'On GitHub, your account’s “noreply” address keeps your personal email private.',
  repoSettings: 'Repository settings',
  repoSettingsEllipsis: 'Repository settings…',
  groups: {
    access: 'Identity & access',
    git: 'Git',
    ai: 'AI',
  },
  sections: {
    identity: 'Identity',
    remotes: 'Remotes and accounts',
    hooks: 'Hooks',
    gitignore: '.gitignore',
    ai: 'AI assistants',
  },
  repoTitle: 'Commit author',
  commitsAs: 'Commits in this repository are authored by',
  source: {
    local: 'Repository-specific',
    global: 'Global author',
    none: 'Not set',
  },
  override: 'Repository-specific identity',
  overrideDesc:
    'Overrides the global author for this repository only (user.name and user.email in .git/config). Handy for a work repository on a personal machine, or the other way around.',
  overrideRemoved: 'This repository uses the global author again',
  editGlobal: 'Edit the global author…',
  missing: 'No Git identity: set a name and an email address to be able to commit.',
  missingShort: 'Missing Git identity: click to set it',
  commitAs: 'Commit as',
  change: 'Change the commit author for this repository',
};
