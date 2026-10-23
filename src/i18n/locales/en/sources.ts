import type { Messages } from '../../index';

/** Shared sources: team hooks and skills (Git repository or folder). */
export const sources: Messages['sources'] = {
  section: 'Shared sources',
  intro:
    'A Git repository or a folder (network share included) that provides hooks and skills to the whole team. Gitsune keeps a local copy and keeps it up to date.',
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
  emptyBody:
    'Add the repository or folder where your team keeps its hooks and skills. Expected layout:',
  emptyTree: `team-skills/
├─ gitsune-pack.json        (optional: name, version)
├─ hooks/
│  ├─ commit-msg
│  └─ pre-push
├─ skills/
│  └─ code-review/
│     └─ SKILL.md
└─ instructions/            (coming soon)`,
  kind: { git: 'Git repository', folder: 'Folder' },
  form: {
    title: 'New source',
    kind: 'Type',
    url: 'Repository URL',
    urlPlaceholder: 'https://github.com/team/skills.git',
    folder: 'Folder',
    folderPlaceholder: 'C:\\Share\\skills, \\\\server\\share\\skills or /srv/skills',
    pickFolder: 'Choose a folder',
    name: 'Name (optional)',
    channel: 'Tracked version',
    branch: 'Branch (empty: default branch)',
    account: 'Account',
    policy: 'Updates',
    policyDefault: 'Depends on content (prompt if there are hooks)',
    submit: 'Add',
    adding: 'Installing…',
    cancel: 'Cancel',
  },
  channel: {
    stable: 'Stable (latest vX.Y.Z tag)',
    continuous: 'Continuous (branch head)',
    stableShort: 'stable',
    continuousShort: 'continuous',
  },
  policy: {
    auto: 'Automatic',
    prompt: 'Prompted',
    autoDesc: 'Applied as soon as they are found.',
    promptDesc: 'Reported: you read the changelog, then “Update”.',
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
  instructions: '{count} instruction file(s) (supported soon)',
  targetsTitle: 'Deploy to',
  targetsDesc:
    'User folders: these skills apply in every repository. Link (or junction on Windows), otherwise copy.',
  target: {
    claude: 'Claude',
    copilot: 'GitHub Copilot',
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
    available: '“{name}”: {version} available',
    applied: '“{name}” updated to {version}',
    upToDate: 'Shared sources are up to date',
    added: 'Source “{name}” added',
  },
  globalSkills: 'Global skills (every repository): {names}',
  globalSkillsHint: 'Deployed from shared sources (Settings › Shared sources).',
  hooksFromSource: 'Hooks from a shared source',
  hooksFromSourceNone: 'No source with hooks',
  hooksFromSourceHint:
    'The global folder points to the source’s local copy: updating the source updates the hooks.',
};
