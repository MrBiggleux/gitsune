import type { Messages } from '../../index';

/** Gitsune updates (GitHub releases): badge, dialog, Settings › About. */
export const updates: Messages['updates'] = {
  title: 'Updates',
  badge: 'Version {version}',
  available: 'Gitsune {version} is available',
  upToDate: 'Gitsune is up to date.',
  from: 'You have {version}',
  prerelease: 'Pre-release',
  signed: 'Signed',
  signedHint:
    'The installer is verified by its signature (Gitsune’s key) and its SHA-256 checksum.',
  checksum: 'Checksum verified',
  checksumHint:
    'The installer is verified by the SHA-256 checksum published with the GitHub release (no signature yet).',
  installRestart: 'Install and restart',
  downloadOpen: 'Download and open',
  openSite: 'View on GitHub',
  later: 'Later',
  skip: 'Skip this version',
  downloading: 'Downloading… {percent}%',
  installing: 'Verifying and starting the installer…',
  restarting: 'Installing: Gitsune will restart.',
  opened: 'The installer is open: follow its steps, then restart Gitsune.',
  noNotes: 'No notes for this version.',
  site: 'Release on GitHub',
  settings: {
    current: 'Installed version: {version}',
    check: 'Check now',
    checking: 'Checking…',
    upToDate: 'Gitsune is up to date.',
    available: 'Version {version} available',
    show: 'Show',
    auto: 'Check for updates automatically',
    autoDesc: 'At startup, then every 6 hours: a single read of the GitHub releases.',
    prerelease: 'Offer pre-releases',
    prereleaseDesc: 'Test versions (0.6.0-beta.1…), before their final release.',
    skipped: 'Version {version} skipped',
    unskip: 'Offer it again',
  },
};
