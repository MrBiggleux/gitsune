import type { Messages } from '../../index';

export const gitflow: Messages['gitflow'] = {
  on: 'Enabled',
  off: 'Disabled',
  start: 'Start a branch…',
  loadFailed: 'Could not read the Git Flow configuration',
  branchesTitle: 'Permanent branches',
  masterDesc: 'Released versions: receives releases and hotfixes, with their tag.',
  developDesc: 'Integration of ongoing work: receives features, bugfixes, releases and hotfixes.',
  missingBranch: 'Missing branch: it will be created from {base}.',
  sameBranches: 'The production and development branches must be different.',
  prefixesTitle: 'Branch prefixes',
  finishTitle: 'Finishing branches',
  keep: 'Keep finished branches',
  keepDesc:
    'Otherwise a branch is deleted after its merge (gitflow.<type>.finish.keep). Can be changed at each finish.',
  tag: 'Tag releases and hotfixes',
  tagDesc:
    'Tag message prefilled when finishing a release or hotfix (gitflow.<type>.finish.notag).',
  active: { one: 'Ongoing branch ({count})', other: 'Ongoing branches ({count})' },
  save: 'Save',
  saved: 'Git Flow configuration saved',
  saveFailed: 'Could not save the Git Flow configuration',
  disable: 'Disable Git Flow',
  disableTitle: 'Disable Git Flow?',
  disableMessage:
    'The gitflow.* configuration is removed from this repository. Branches (production, development, ongoing branches) stay untouched.',
  disabled: 'Git Flow disabled',
  disableFailed: 'Could not disable Git Flow',
  compat: 'gitflow.* in .git/config, compatible with git flow (AVH)',
};
