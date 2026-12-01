import type { Messages } from '../../index';

export const run: Messages['run'] = {
  tools: {
    'windows-terminal': 'Windows Terminal',
    pwsh: 'PowerShell 7',
    'windows-powershell': 'Windows PowerShell',
    cmd: 'Command Prompt',
    'git-bash': 'Git Bash',
    wsl: 'WSL',
    'vs-powershell': 'Developer PowerShell · {detail}',
    'vs-cmd': 'Developer Command Prompt · {detail}',
    'mac-terminal': 'Terminal',
    iterm: 'iTerm',
    linux: '{detail}',
  },
  defaultTerminal: 'Default terminal',
  runner: {
    label: 'Where to run it',
    auto: 'Automatic ({name})',
    title:
      'Automatic: the shell that fits the script type (PowerShell for a .ps1, cmd for a .cmd), otherwise the repository’s script profile. Pick another profile when needed, for instance Visual Studio’s Developer PowerShell.',
  },
  defaultShell: 'Default shell',
  installed: 'Installed terminals',
  otherTerminals: 'Other terminals',
  terminalHint: 'Right-click or arrow: other terminals',
  terminalSettings: 'Terminal settings…',
  commands: 'Commands and scripts',
  packageScripts: 'package.json scripts · {manager}',
  packageScriptsIn: '{dir}/package.json scripts · {manager}',
  packagesTitle: 'package.json scripts',
  scriptFiles: 'Script files',
  repoRoot: 'Repository root',
  truncated: 'Very large repository: partial list',
  allScripts: { one: '{count} script', other: '{count} scripts' },
  customCommands: 'Custom commands',
  empty: 'No script or command for this repository',
  manage: 'Manage commands…',
  failed: 'Could not run “{name}”',
  loadFailed: 'Could not read the commands',
  saveFailed: 'Could not save the command',
  options: {
    hide: 'Hide from the Commands menu',
    show: 'Show in the Commands menu',
    admin: 'Run as administrator',
    adminOff: 'Stop running as administrator',
    sudo: 'Run with sudo (administrator)',
    sudoOff: 'Stop running with sudo',
  },
  editor: {
    add: 'New command',
    name: 'Name',
    namePlaceholder: 'Command name (e.g. Visual Studio build)',
    profile: 'Run in',
    scope: 'Offered in',
    scopeRepo: 'This repository',
    scopeAll: 'All repositories',
    script: 'Script',
    scriptHint:
      'Runs in the repository folder, in a new terminal that stays open. Gitsune has every new or changed script confirmed in a system window. Ctrl+Enter: save.',
    save: 'Save',
    run: 'Run',
    edit: 'Edit',
    delete: 'Delete',
    deleteTitle: 'Delete command',
    deleteMessage: 'Delete the command “{name}”?',
    moreLines: { one: '(+{count} line)', other: '(+{count} lines)' },
    emptyRepo: 'No command specific to this repository.',
    emptyGlobal: 'No command for all repositories.',
  },
  repo: {
    scriptsTitle: 'Repository scripts',
    scriptsDesc:
      'package.json scripts (started with npm, pnpm, Yarn or Bun) and script files, run in a terminal opened in their folder. Gitsune asks for confirmation the first time a script runs, and again if it changes.',
    subfolders: 'Also search subfolders',
    subfoldersDesc:
      'Up to 6 levels deep, skipping files ignored by .gitignore, node_modules, hidden folders and submodules.',
    files: 'Script files',
    filesDesc:
      'PowerShell (.ps1), Command Prompt (.cmd, .bat), shell (.sh), Node (.mjs, .cjs, .js) and Python (.py). .js and .py files only at the root or in a scripts, tools, bin or ci folder.',
    noScripts: 'No script at the root of this repository.',
    noScriptsDeep: 'No script in this repository.',
    optionsHint:
      'Eye: hide a script from the Commands menu and the palette. Shield: run it as administrator (Windows prompt, or sudo and your password in the terminal).',
    scriptProfile: 'Run scripts in',
    scriptProfileDesc:
      'Visual Studio’s Developer PowerShell, for instance, for a project that builds native code.',
    likeTerminal: 'Same as the terminal (Settings)',
    commandsTitle: 'Custom commands',
    commandsDesc:
      'Your own scripts (environment variables, builds, several commands in a row), offered in the toolbar’s Commands menu.',
    shared: {
      one: '{count} command for all repositories is also offered here.',
      other: '{count} commands for all repositories are also offered here.',
    },
    sharedLink: 'Settings › Terminal',
  },
  settings: {
    profile: 'Terminal',
    profileDesc:
      'Opened by the Terminal button and the shortcut; the others stay in the button’s menu.',
    missing: 'Terminal not found',
    missingDesc:
      'This terminal is no longer installed: the Terminal button will fail until another one is chosen.',
    commandsTitle: 'Commands for all repositories',
    commandsDesc:
      'Offered in every repository’s Commands menu and run in its folder. Commands specific to a repository are set in its settings.',
  },
};
