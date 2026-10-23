import type { Messages } from '../../index';

export const labels: Messages['labels'] = {
  title: 'Labels',
  newLabel: 'New label…',
  newTitle: 'New label',
  editTitle: 'Edit label',
  name: 'Name',
  namePlaceholder: 'Personal, Work, Client…',
  color: 'Color',
  create: 'Create',
  save: 'Save',
  edit: 'Edit…',
  delete: 'Delete',
  exists: 'A label already has this name',
  filter: 'Filter by label',
  filterAll: 'All repositories',
  filterHint: 'Repositories with at least one of the selected labels',
  noMatch: 'No repository has these labels.',
  settingsDesc:
    'Labels to organize repositories (home, quick open, tabs). They stay in Gitsune: Git tags are not affected.',
  none: 'No labels yet: add some here or from a repository’s menu (right-click).',
  add: 'Add a label',
  used: { one: '{count} repository', other: '{count} repositories' },
  deleteTitle: 'Delete the “{name}” label?',
  deleteMessage: {
    one: 'It will be removed from {count} repository. The repositories themselves don’t change.',
    other:
      'It will be removed from {count} repositories. The repositories themselves don’t change.',
  },
  quickOpenHint: '#label to filter',
};
