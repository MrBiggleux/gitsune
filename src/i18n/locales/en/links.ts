import type { Messages } from '../../index';

export const links: Messages['links'] = {
  title: 'Links and issues',
  auto: 'Host references',
  autoDesc:
    'GitHub: #12, GH-12, owner/repo#12 · GitLab: #12, !34 · Azure DevOps: AB#12, !34 · Bitbucket: #12. Web addresses are always clickable.',
  trackers: 'Issue tracker rules',
  trackersDesc:
    'A regular expression finds the reference; the issue URL reuses its groups ($1, $2…). The scope limits the rule to repositories whose path or remote URL contains that text.',
  enabled: 'Enabled',
  name: 'Name (Jira, Linear…)',
  pattern: 'Pattern',
  url: 'Issue URL',
  scope: 'Scope',
  scopePlaceholder: 'All repositories (or: contoso, ~/work…)',
  invalid: 'Invalid regular expression.',
  add: 'Add a rule',
  deleteTitle: 'Delete the “{name}” rule?',
  deleteMessage: 'Its references will no longer become links.',
  unnamed: 'unnamed',
  presets: 'Templates…',
  test: 'Try it',
  sampleText: 'PROJ-42: fix the computation (see https://example.com/doc)',
  deep: {
    invalidTitle: 'gitsune:// link rejected',
    invalid: {
      repo: 'The repository must be the absolute path of a local folder.',
      path: 'Invalid file path: relative to the repository, without “..”.',
      sha: 'Invalid commit id.',
      line: 'Invalid line number.',
      name: 'Invalid branch name.',
      message: 'Commit message empty or too long.',
      folder: 'The folder must be an absolute path.',
      command: 'Unknown command.',
      network:
        'Gitsune does not know this network folder yet: open it from Gitsune first (Open a repository).',
    },
    openTitle: 'Open this repository?',
    openMessage:
      'A link from another application or a web page asks to open “{path}”, which Gitsune does not know yet. Opening a repository reads its configuration and can run its hooks: only accept if you trust this folder.',
    open: 'Open',
    workspaceMissing: 'This workspace is no longer in Gitsune',
    branchCurrent: 'Already on branch {name}',
    branchMissing: 'Branch {name} does not exist',
    switchTitle: 'Switch to branch {name}?',
    switchMessage: 'A link from another application asks to check out branch {name}.',
    switch: 'Switch',
    replaceTitle: 'Replace the commit message?',
    replaceMessage:
      'A link from another application suggests a message. The current draft (“{message}”) will be replaced.',
    replace: 'Replace',
  },
};
