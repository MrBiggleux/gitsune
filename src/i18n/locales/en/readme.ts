import type { Messages } from '../../index';

export const readme: Messages['readme'] = {
  back: 'Back to graph',
  title: 'README',
  palette: 'Show README',
  none: 'This repository has no README.',
  truncated: 'File truncated: only the first megabyte is shown.',
  backToReadme: 'README',
  refresh: 'Reload',
  openFile: 'Open the file',
  copy: 'Copy',
  run: 'Run',
  runHint: 'Run in a terminal, at the repository root (after confirmation)',
  runTitle: 'Run a README command',
  runLead:
    'Command taken from {file}, to run in a terminal opened at the repository root. You can edit it before running it.',
  runConfirm: 'Run…',
  placeholders: 'Values to replace before running: {values}.',
  terminal: 'Terminal',
  defaultTerminal: 'Default terminal',
  otherShell: 'This block is written for {language}: in another shell, some lines may not work.',
  trust:
    'Expected shell: {shell}. This command comes from the repository: Gitsune will show its exact text in a system confirmation before running it.',
  shells: {
    posix: 'sh / bash',
    powershell: 'PowerShell',
    cmd: 'Command Prompt (cmd)',
  },
  started: 'Command started in a terminal',
  failed: 'Could not run the command',
  onOpen: 'Show the README when opening a repository',
  onOpenHint:
    'A repository opened in a new tab (clone, folder, recent, palette…) shows its README, if it has one. Tabs already open keep their view.',
};
