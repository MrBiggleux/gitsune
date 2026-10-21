import type { Messages } from '../../index';

export const gitignore: Messages['gitignore'] = {
  menu: {
    add: 'Add to .gitignore',
    folder: 'Ignore all files in {dir}',
    extension: 'Ignore all *.{ext} files',
    file: 'Ignore {name}',
    custom: 'Custom pattern…',
  },
  target: 'File',
  targets: {
    gitignore: '.gitignore',
    exclude: '.git/info/exclude',
  },
  targetHints: {
    gitignore: 'At the repository root, shared with others (to be committed).',
    exclude: 'Local to this copy of the repository, never shared.',
  },
  dialog: {
    title: 'Add to .gitignore',
    rules: 'Rules (glob patterns, one per line)',
    rulesHelp:
      '* : anything but “/” · ** : any folders · leading / : from the root · trailing / : folders only · ! : re-include · # : comment. Git doesn’t support regular expressions.',
    placeholder: '*.log\n/build/\n!keep.log',
    submit: 'Add',
  },
  preview: {
    title: 'Ignored items',
    noRules: 'Type rules to see what they would ignore.',
    empty: 'No item in the repository matches these rules.',
    loading: 'Searching…',
    count: { one: '{count} item', other: '{count} items' },
    files: { one: '{count} file', other: '{count} files' },
    tracked: 'tracked',
    trackedHint: 'Already tracked: Git will keep tracking it until it is removed from the index.',
    trackedCount: { one: '{count} tracked', other: '{count} tracked' },
    untrack: {
      one: 'Remove the tracked item from the index (git rm --cached)',
      other: 'Remove the {count} tracked items from the index (git rm --cached)',
    },
    truncated: 'List limited to the first {count} items.',
  },
  added: {
    one: '{count} rule added to {file}',
    other: '{count} rules added to {file}',
  },
  alreadyThere: 'These rules are already in {file}',
  untracked: 'Removed from the index: remember to commit the deletion.',
  failed: 'Couldn’t write {file}',
  settings: {
    section: '.gitignore',
    desc: 'The file is changed on disk, without a commit: the .gitignore change will show up in the working changes.',
    save: 'Save',
    revert: 'Discard changes',
    unsaved: 'Unsaved',
    saved: '{file} saved',
    templates: 'Templates',
    templateAdded: '“{name}” template appended',
    lines: { one: '{count} line', other: '{count} lines' },
    loadFailed: 'Couldn’t read {file}',
  },
};
