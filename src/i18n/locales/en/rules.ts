import type { Messages } from '../../index';

export const rules: Messages['rules'] = {
  description:
    'Rules shared by several repositories: a common process (protected and hidden branches, commit message convention…) defined once. Lists add up from one level to the next; for a single value, the most specific level wins (repository, then workspace, then common).',
  level: 'Level',
  common: 'All repositories (common)',
  commonDesc:
    'Apply to every repository. Stored in a Gitsune file that your global Git configuration includes (include in ~/.gitconfig): git reads them too.',
  workspaceDesc:
    'Added to the common rules for the repositories in {path}. Stored in a Gitsune file that Git includes for this folder (includeIf in ~/.gitconfig).',
  noWorkspace: 'Add a workspace (Settings › Git) to define rules for the repositories of a folder.',
  levelCommon: 'common',
  levelWorkspace: 'workspace: {name}',
  inheritedValue: 'Inherited: {value} ({level})',
  inheritedChip: 'Inherited ({level}): change it at that level',
  noInheritedConvention: 'No inherited convention.',
  blocking: 'blocking',
  repoInherits: 'This repository also applies the common rules.',
  repoInheritsWorkspace:
    'This repository also applies the common rules and those of the “{name}” workspace.',
  repoAlone: 'This repository only applies its own rules: common and workspace rules are ignored.',
  apply: 'Apply common and workspace rules',
  editCommon: 'Common rules…',
  editWorkspace: '“{name}” rules…',
  ownLanguages: 'Enforce languages',
  workspaceRules: 'Rules…',
  workspaceRulesTitle: 'Rules for the repositories of this workspace',
  saveFailed: 'Could not save the rules',
  removeFailed: 'Could not remove the workspace rules',
  scope: {
    repo: 'this repository',
    workspace: 'the repositories of this workspace',
    common: 'all repositories',
  },
};
