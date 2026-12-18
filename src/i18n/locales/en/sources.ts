import type { Messages } from '../../index';

/** Shared sources: team hooks and skills (Git repository or folder). */
export const sources: Messages['sources'] = {
  section: 'Shared sources',
  title: 'Shared sources',
  intro: {
    hooks:
      'A Git repository or a folder (network share included) that provides hooks to the whole team: a repository dedicated to hooks, or a common hooks and skills repository. Gitsune keeps a local copy and keeps it up to date.',
    skills:
      'A Git repository or a folder (network share included) that provides skills to the whole team: a repository dedicated to skills, or a common hooks and skills repository. Gitsune keeps a local copy, keeps it up to date and deploys its skills below.',
  },
  add: 'Add a source',
  checkAll: 'Check all',
  checking: 'Checking…',
  checkEvery: 'Check for updates',
  checkEveryDesc: 'At startup, then at this interval; “Check” does it on demand.',
  hours: {
    '0': 'At startup only',
    '1': 'Every hour',
    '3': 'Every 3 hours',
    '6': 'Every 6 hours',
    '12': 'Every 12 hours',
    '24': 'Once a day',
  },
  emptyTitle: 'No shared source',
  emptyBody: {
    hooks:
      'Add the repository or folder where your team keeps its hooks. Expected layout (hooks at the root, or in hooks/):',
    skills:
      'Add the repository or folder where your team keeps its skills. Expected layout (skills at the root, in skills/, or as in a project: .claude/skills/, .github/skills/, instructions in .github/instructions/):',
  },
  emptyTree: {
    hooks: `team-hooks/
├─ commit-msg
├─ pre-push
└─ lib/                     (helper scripts: in hooks/ only)`,
    skills: `team-skills/
├─ code-review/
│  └─ SKILL.md
└─ release/
   ├─ SKILL.md
   └─ template.md`,
  },
  kind: { git: 'Git repository', folder: 'Folder' },
  scope: {
    all: 'Hooks and skills (common repository)',
    hooks: 'Hooks only (dedicated repository)',
    skills: 'Skills only (dedicated repository)',
    allShort: 'Hooks and skills',
  },
  scopeAllHint: 'Common repository: its hooks are in the Hooks tab, its skills in the Skills tab.',
  scopeDesc:
    'The rest of the source’s content is ignored: neither offered to repositories nor deployed.',
  recursiveLabel: 'Include subfolders',
  recursiveDesc:
    'Skills organized by topic (dotnet/review/SKILL.md): searched at any depth in the skills folders, not only at their first level. Each skill keeps its folder name.',
  form: {
    scope: 'Content used',
    recursive: 'Subfolders',
    from: 'Repository',
    fromAccounts: 'From my accounts',
    fromUrl: 'By URL',
    repository: 'Repository from your accounts',
    searchRepos: 'Search repositories…',
    loadingRepos: 'Loading the account’s repositories…',
    noRepos: 'No repository matches.',
    private: 'private',
    title: 'New source',
    kind: 'Type',
    url: 'Repository URL',
    urlPlaceholder: 'https://github.com/team/skills.git',
    folder: 'Folder',
    folderPlaceholder: 'C:\\Share\\skills, \\\\server\\share\\skills or /srv/skills',
    pickFolder: 'Choose a folder',
    name: 'Name (optional)',
    channel: 'Follow',
    branch: 'Branch (empty: default branch)',
    account: 'Account',
    policy: 'Updates',
    policyDefault: 'Prompted (default)',
    submit: 'Add',
    adding: 'Installing…',
    cancel: 'Cancel',
  },
  channel: {
    stable: 'Tags',
    continuous: 'Branch',
    stableShort: 'follows tags',
    continuousShort: 'follows the branch',
  },
  channelDesc: {
    stable: 'Updated on each new vX.Y.Z tag (the latest one).',
    continuous:
      'Updated on each commit pushed to the branch, no tags needed. A repository without vX.Y.Z tags follows its default branch automatically.',
  },
  branchTitle: 'Followed branch',
  branchDesc: 'Empty: the repository’s default branch. Changing the branch checks right away.',
  review: {
    title: 'This version widens what the source can do',
    hint: 'It was not applied automatically: review these changes before “Update”.',
    badge: { one: 'Update to review', other: '{count} updates to review' },
    badgeTitle: 'Held back: they widen what the source can do. Click to review them.',
  },
  policy: {
    auto: 'Automatic',
    prompt: 'Prompted',
    autoDesc:
      'Applied as soon as they are found, then reported with what they add. A version that adds a hook (run on every commit) is always prompted, with the details; for skills, choose below what applies without review.',
    promptDesc: 'Reported: you read the changelog, then “Update”.',
  },
  accept: {
    skills: 'Apply new skills',
    skillsDesc: 'A skill is text read by the assistant: added automatically, then reported.',
    tools: 'Apply changed allowed tools',
    toolsDesc:
      'A skill that changes its allowed tools (allowed-tools) can run other tools without asking you.',
    executables: 'Apply new executables',
    executablesDesc:
      'Scripts and programs shipped with the skills, which the assistant can run. Off: the version is held back.',
  },
  signedTags: 'Require signed tags',
  signedTagsSoon: 'Not supported yet: tag signatures are not verified.',
  status: {
    'up-to-date': 'Up to date',
    'update-available': 'Update available',
    error: 'Error',
    conflict: 'Conflict',
    'not-installed': 'Not installed',
  },
  version: 'Version {version}',
  noVersion: 'No version installed',
  lastCheck: 'Checked {time}',
  neverChecked: 'Never checked',
  available: '{version} available',
  changelog: 'Changes',
  changelogEmpty: 'Folder content changed.',
  changelogMore: 'and more changes…',
  check: 'Check',
  update: 'Update',
  updateTo: 'Update to {version}',
  rollback: 'Back to {version}',
  remove: 'Remove',
  removeTitle: 'Remove the source “{name}”?',
  removeMessage:
    'Its local copy is deleted, along with the skills Gitsune deployed for it. Folders Gitsune didn’t create are left untouched.',
  settings: 'Settings',
  content: 'Content',
  hooksTitle: 'Hooks',
  hooksNone: 'No hooks',
  useHooks: 'Use as global hooks',
  usedHooks: 'Gitsune’s global hooks',
  stopHooks: 'Stop using',
  useHooksDone: 'The hooks of “{name}” are now the global hooks',
  skillsTitle: 'Skills',
  skillsNone: 'No skills',
  skillInclude: 'Deploy the skill “{name}”',
  instructions: '{count} instruction file(s): deploy them from a repository’s “AI assistants” page',
  targetsTitle: 'Deploy to',
  targetsDesc:
    'User folders: these skills apply in every repository, without writing anything to them. Link (or junction on Windows), otherwise copy.',
  target: {
    claude: 'Claude',
    copilot: 'GitHub Copilot',
    agents: 'Agents (shared)',
  },
  deploy: {
    ok: 'Deployed',
    modified: 'Copy modified in place',
    kept: 'Copy kept (no longer updated)',
    foreign:
      'A folder “{skill}” already exists in {dir}: Gitsune didn’t create it, so it is left untouched.',
    orphan: 'Removed from the source, but the copy was modified: left in place.',
    failed: 'Deployment failed',
    keepMine: 'Keep mine',
    replace: 'Replace',
    mode: { link: 'link', junction: 'junction', copy: 'copy' },
  },
  failed: {
    add: 'Couldn’t add the source',
    check: 'Couldn’t check “{name}”',
    update: 'Couldn’t update “{name}”',
    action: 'Source action failed',
  },
  notify: {
    review: '“{name}”: {version} needs review (wider rights)',
    available: '“{name}”: {version} available',
    applied: '“{name}” updated to {version}',
    upToDate: 'Shared sources are up to date',
    added: 'Source “{name}” added',
    followsBranch: '“{name}” has no vX.Y.Z tag: it follows its default branch',
  },
  /** Items deployed in a repository (“AI assistants” page, repository banner). */
  repo: {
    group: 'Shared sources',
    addFromSource: 'From a shared source…',
    deployTitle: 'Deploy from a shared source',
    source: 'Source',
    noOffers: 'No shared source with content. Add one in Settings › Shared sources.',
    kinds: { skill: 'Skills', instruction: 'Instructions', hooks: 'Hooks' },
    alreadyDeployed: 'already deployed',
    skillTargets: 'Skills for',
    instructionTarget: 'Instructions in',
    targets: {
      claude: 'Claude (.claude/skills)',
      copilot: 'GitHub Copilot (.github/skills)',
      hooks: 'Repository hooks',
      'agents-md': 'AGENTS.md (managed block)',
      'claude-md': 'CLAUDE.md (managed block)',
      'claude-local-md': 'CLAUDE.local.md (managed block, personal)',
      'copilot-instructions': '.github/copilot-instructions.md (managed block)',
      'copilot-file': 'Copilot file (.github/instructions)',
    },
    targetHints: {
      claude: 'Skills folder read by Claude Code.',
      copilot: 'Skills folder read by GitHub Copilot.',
      hooks: 'Shared: copied into .githooks; local: core.hooksPath points to the source copy.',
      'agents-md': 'A tagged block is appended to the file; the rest of the file is never touched.',
      'claude-md': 'A tagged block is appended to the file; the rest of the file is never touched.',
      'claude-local-md': 'Claude Code’s personal file, never committed.',
      'copilot-instructions':
        'A tagged block is appended to the file; the rest of the file is never touched.',
      'copilot-file':
        'A whole <source>-<name>.instructions.md file, with its applyTo pattern (** by default).',
    },
    mode: { local: 'Local', shared: 'Shared' },
    modeLong: { local: 'Local, just for you', shared: 'Shared with the team (committed)' },
    modeHint: {
      local:
        'Just for you: a link to the source copy (a junction on Windows, otherwise a copy), excluded from Git through .git/info/exclude.',
      shared:
        'Real files, to commit for the whole team. Source updates are offered, never applied without your consent.',
    },
    modeForced: '{target}: always in {mode} mode.',
    toDeploy: { one: '{count} item to deploy', other: '{count} items to deploy' },
    deploy: 'Deploy',
    deployed: { one: '{count} item deployed', other: '{count} items deployed' },
    deployFailed: 'Could not deploy “{item}”',
    facts: { source: 'Source', target: 'Destination', mode: 'Mode', files: 'Files' },
    status: {
      'up-to-date': 'up to date',
      'update-available': 'update',
      modified: 'modified',
      missing: 'missing',
      orphan: 'removed from source',
      'source-missing': 'source removed',
    },
    statusHint: {
      missing:
        'The deployed files are gone from the repository. “Take the new version” writes them again; “Remove” forgets the item.',
      orphan:
        'This item no longer exists in the source. The files stay as they are; “Remove” deletes them if they were not modified.',
      'source-missing':
        'The source is no longer installed (Settings › Shared sources). The files stay as they are.',
    },
    versionIgnored: 'version ignored',
    blockBadge: 'managed block: {key} {version}',
    blockTitle:
      'Block between the <!-- gitsune:begin … --> and <!-- gitsune:end … --> tags: Gitsune replaces it on every source update.',
    fileTitle: 'Deployed from the shared source “{name}”',
    upToDate: 'Up to date. A new source version will be offered here and in the repository banner.',
    upToDateLocal: 'Up to date. Local copies are refreshed automatically on every source update.',
    updateAvailable: '{version} available (installed: {installed})',
    sharedHint:
      'Shared files: nothing changes without your consent. After “Apply”, the changes wait for a commit.',
    localHint: 'Local copy: it will be refreshed on the next re-evaluation.',
    conflictTitle: 'Modified in the repository, and {version} available',
    conflictHint:
      'Local changes in: {files}. Choose which version to keep; nothing is overwritten without your consent.',
    modifiedTitle: 'Modified since it was deployed',
    modifiedHint:
      'Local changes in: {files}. The next source update will ask you which version to keep.',
    keepMine: 'Keep mine',
    take: 'Take the new version',
    restore: 'Restore the source version',
    takeTitle: 'Replace “{item}” with the source version?',
    takeMessage:
      'Your changes in {files} are replaced (they stay in Git history if they were committed).',
    keptMine: '“{item}”: your version is kept',
    tookIncoming: '“{item}”: new version applied',
    showDiff: 'Show diff',
    hideDiff: 'Hide diff',
    diffLegend: ' — “−”: the repository, “+”: {version}',
    diffNone: 'No difference with the source.',
    diffFailed: 'Could not compare',
    remove: 'Remove',
    removeTitle: 'Remove “{item}” from the repository?',
    removeShared:
      'Deployed files are deleted if they were not modified (managed block: only the block is removed). The deletion shows up in the changes.',
    removeLocal: 'The local copy or link is deleted, along with its Git exclusion.',
    removed: '“{item}” removed from the repository',
    failed: 'Repository source action failed',
    banner: 'Updates available from “{name}” {version}: {items}',
    items: { one: '{count} item', other: '{count} items' },
    bannerConflicts: {
      one: 'including {count} modified in the repository, to resolve',
      other: 'including {count} modified in the repository, to resolve',
    },
    see: 'View',
    apply: 'Apply',
    applyOptions: 'Other ways to apply',
    applyOnBranch: 'Apply on a new branch ({branch})',
    resolve: 'Resolve…',
    later: 'Later',
    ignore: 'Ignore this version',
    applied: {
      one: '“{name}” {version}: {count} item updated',
      other: '“{name}” {version}: {count} items updated',
    },
    appliedHint: 'The modified files wait for a commit.',
    conflictsLeft: {
      one: '{count} item modified in the repository was not updated',
      other: '{count} items modified in the repository were not updated',
    },
    conflictsHint: 'Choose which version to keep in Repository settings › AI assistants.',
    editBlockWarning:
      'You are editing the managed block {keys}: the next source update will ask you which version to keep.',
    editFileWarning:
      'File deployed from “{name}”: editing it will cause a conflict on the next source update.',
    usedIn: 'Used in',
    usedInNone: 'No open or recent repository uses this source.',
    usedInPending: { one: '{count} update', other: '{count} updates' },
    usedInConflicts: { one: '{count} conflict', other: '{count} conflicts' },
    openRepoAi: 'Open the AI assistants of {name}',
  },
  globalSkills: 'Global skills (every repository): {names}',
  globalSkillsHint: 'Deployed from shared sources (Settings › Shared sources).',
  hooksFromSource: 'Hooks from a shared source',
  hooksFromSourceNone: 'No source with hooks',
  hooksFromSourceHint:
    'The global folder points to the source’s local copy: updating the source updates the hooks.',
};
