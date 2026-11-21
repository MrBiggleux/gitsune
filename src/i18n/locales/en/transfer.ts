import type { Messages } from '../../index';

/** Settings › Transfer: export and import of the settings (moving to another machine). */
export const transfer: Messages['transfer'] = {
  section: 'Transfer',
  lead: 'Take your settings to another machine: one file carries your preferences, accounts, repositories and how they are organized. On import, Gitsune adapts the paths and offers to clone the missing repositories again.',
  secrets:
    'No secret is exported: tokens, passphrases and API keys stay in the system keychain, to be entered again after the import.',
  parts: {
    preferences: {
      title: 'Preferences',
      desc: 'Appearance, language, Git, AI, spelling, issue links, panel layout.',
    },
    accounts: {
      title: 'Accounts',
      desc: 'Hosts, usernames and accounts chosen per repository, without the tokens.',
    },
    workspace: {
      title: 'Workspace',
      desc: 'Known repositories and their remotes, tabs and groups, names, labels, workspaces.',
    },
    repoSettings: {
      title: 'Repository settings',
      desc: 'Settings of each repository, common and workspace rules.',
    },
    hooks: {
      title: 'Hooks and sources',
      desc: 'Global hooks (scripts included) and shared sources.',
    },
  },
  counts: {
    preferences: { one: '{count} setting', other: '{count} settings' },
    accounts: { one: '{count} account', other: '{count} accounts' },
    workspace: { one: '{count} repository', other: '{count} repositories' },
    repoSettings: { one: '{count} rule level', other: '{count} rule levels' },
    hooks: { one: '{count} hook or source', other: '{count} hooks or sources' },
  },
  exportTitle: 'Export',
  exportDesc: 'Choose what the file carries.',
  export: 'Export…',
  exporting: 'Exporting…',
  exportDialog: 'Export Gitsune settings',
  exported: 'Settings exported',
  exportFailed: 'Could not export the settings',
  importTitle: 'Import',
  importDesc:
    'Accounts, repositories, labels and workspaces are added to those of this machine; imported preferences and settings replace the current ones.',
  choose: 'Choose a file…',
  importDialog: 'Import Gitsune settings',
  readFailed: 'Could not read the file',
  invalid: 'This file is not a Gitsune settings export.',
  newer: 'This file comes from a newer version of Gitsune: update Gitsune to import it.',
  origin: 'Exported on {date} · {platform} · Gitsune {version}',
  platforms: { windows: 'Windows', macos: 'macOS', linux: 'Linux' },
  folders: 'Folders',
  foldersDesc:
    'Where to find, on this machine, the folders of the other one: each path is rewritten using the most specific folder.',
  home: 'Home folder',
  runnable: {
    title: 'Check before importing',
    desc: 'This file installs code or programs that Gitsune will run. Only import it if it comes from someone you trust.',
    hook: 'Global hook',
    hooksDir: 'Hooks folder',
    source: 'Shared source',
    terminal: 'Terminal command',
    mergeTool: 'Merge tool',
    aiUrl: 'Local AI address',
    aiCompatibleUrl: 'OpenAI compatible AI endpoint',
    signing: 'Signing program',
    showScript: 'Show the script',
    confirm: 'I have checked these items',
  },
  importAction: 'Import',
  importing: 'Importing…',
  cancel: 'Cancel',
  imported: 'Settings imported',
  report: {
    title: 'Import complete',
    accountsAdded: {
      one: '{count} account added: enter its token in Settings › Accounts.',
      other: '{count} accounts added: enter their tokens in Settings › Accounts.',
    },
    accountsKept: {
      one: '{count} account already present',
      other: '{count} accounts already present',
    },
    repoSettings: {
      one: 'Settings of {count} repository applied',
      other: 'Settings of {count} repositories applied',
    },
    sources: { one: '{count} shared source added', other: '{count} shared sources added' },
    hooks: { one: '{count} global hook written', other: '{count} global hooks written' },
    skipped: 'Left aside (specific to the other system): {items}.',
    skippedItems: {
      mergeTool: 'merge tool',
      terminalCommand: 'terminal command',
      terminalProfile: 'chosen terminal',
      scriptProfiles: 'script terminals',
    },
    openAccounts: 'Open accounts',
    errors: 'Not imported',
    missingTitle: 'Repositories missing from this machine',
    missingDesc:
      'Gitsune can clone them again from their remote, at their new location, then restore their settings and tabs.',
    clone: { one: 'Clone {count} repository', other: 'Clone {count} repositories' },
    cloning: 'Cloning…',
    cloned: { one: '{count} repository cloned', other: '{count} repositories cloned' },
    allPresent: 'All repositories are present on this machine.',
  },
};
