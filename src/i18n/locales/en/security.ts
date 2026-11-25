import type { Messages } from '../../index';

export const security: Messages['security'] = {
  title: 'Security',
  palette: 'Security: GitHub alerts (code scanning, Dependabot, secrets) and SARIF files',
  toolbarTitle:
    'Security: GitHub Advanced Security alerts (code scanning, Dependabot, secrets) and SARIF files',
  refresh: 'Refresh',
  openOnGitHub: 'Open on GitHub',
  sections: {
    code: 'Code scanning',
    dependabot: 'Dependabot',
    secrets: 'Secrets',
    sarif: 'SARIF file',
  },
  scope: {
    branch: 'This branch',
    pr: 'Its PR #{number}',
    noPr: 'Its PR',
    default: 'Default branch',
    branchHint: 'Analyses of “{branch}” (refs/heads/{branch})',
    prHint: 'Analyses of pull request #{number} (merged into its target branch)',
    noPrHint: 'No open pull request for this branch',
    defaultHint: 'Analyses of the repository’s default branch',
  },
  compare: {
    all: 'All',
    introduced: 'Introduced ({count})',
    fixed: 'Fixed ({count})',
    allHint: 'All open alerts of this reference',
    introducedHint: 'Alerts open here but not on the default branch: brought in by the branch',
    fixedHint:
      'Alerts still open on the default branch but fixed here: the branch makes them go away',
  },
  status: {
    introduced: 'New',
    fixed: 'Fixed',
    added: 'Added',
    removed: 'Removed',
    introducedHint: 'Introduced by the branch: not on the default branch',
    fixedHint: 'Fixed by the branch: still open on the default branch',
    addedHint: 'Dependency added (or updated) by the branch',
    removedHint: 'Dependency removed (or replaced) by the branch',
  },
  review: {
    alerts: 'Alerts',
    alertsHint: 'Dependabot alerts of the default branch',
    changes: 'Branch changes',
    changesHint: 'Dependency review: dependencies added or removed from {base} to {head}',
    sameBranch: 'Dependency review: the current branch is the main branch, nothing to compare.',
    snapshots:
      'Incomplete comparison: dependency graph data (snapshots) is missing for one of the branches. Try again after the next analysis.',
    unavailable: 'Dependency review is not available for this branch.',
    unavailableHint:
      'The branch must be pushed to GitHub, and the dependency graph enabled on the repository (Settings › Code security).',
    advisories: 'Known vulnerabilities',
    noAdvisory: 'No known vulnerability for this version.',
    removedHint: 'Removed by the branch: the replacing version, if any, is listed separately.',
  },
  ci: {
    title: 'CI artifacts ({branch})',
    none: 'No downloadable artifact for this branch (GitHub keeps them 90 days by default).',
    open: 'Read the SARIF files of this artifact',
    artifactHint: 'GitHub Actions artifact (run {run})',
  },
  marks: {
    label: {
      one: '{count} security problem on this line',
      other: '{count} security problems on this line',
    },
    open: 'Click to open it in the Security view',
  },
  group: {
    severity: 'Severity',
    rule: 'Rule',
    file: 'File',
  },
  severity: {
    critical: 'Critical',
    high: 'High',
    medium: 'Medium',
    low: 'Low',
    note: 'Note',
  },
  problems: { one: '{count} problem', other: '{count} problems' },
  truncated: 'Partial list: only the first alerts are read.',
  empty: {
    code: 'No open code scanning alert for this reference.',
    dependabot: 'No open Dependabot alert.',
    secrets: 'No exposed secret reported.',
    sarif: 'No result in this file.',
    introduced: 'The branch introduces no alert.',
    fixed: 'The branch fixes no alert of the default branch.',
    review: 'The branch changes no dependency.',
  },
  pick: 'Choose a problem to see its details.',
  detail: {
    rule: 'Rule',
    location: 'Location',
    openAt: '{path}, line {line}',
    notInRepo: 'File outside the repository: {path}',
    openHint: 'Open the file at this line (blame)',
    flow: 'Data flow',
    flowCount: { one: '{count} step', other: '{count} steps' },
    help: 'Rule help',
    loadingHelp: 'Loading the help…',
    noHelp: 'No help for this rule.',
    manifest: 'Manifest',
    dependabotHint:
      'Dependabot watches the dependencies of the default branch. Affected versions and the fixed version: see the alert on GitHub.',
    secretHint: 'Gitsune never reads a secret’s value: see the alert on GitHub.',
  },
  errors: {
    forbidden: 'GitHub refuses access to these alerts.',
    hintGhas:
      'GitHub Advanced Security (Code Security, Secret Protection) may not be enabled on this repository.',
    hintScope:
      'The token needs the “security_events” scope (classic token), or read permission for these alerts (fine-grained token): Settings › Accounts.',
    hintRole: 'Some alerts are reserved to repository admins (often secret scanning).',
    noAnalysis: 'No code scanning analysis for this reference.',
    noAnalysisHint:
      'CodeQL’s default setup only analyzes the default branch, protected branches and pull requests to them: choose “Its PR” or “Default branch”, or open the SARIF file produced by your CI.',
    accounts: 'Accounts…',
    retry: 'Retry',
  },
  sarif: {
    lead: 'Results of an analysis run elsewhere (CodeQL or another tool, usually in CI): useful while GitHub Advanced Security is not enabled on the repository.',
    open: 'Open a SARIF file…',
    change: 'Other file…',
    pickTitle: 'SARIF file',
    recent: 'Recently opened',
    forget: 'Remove from the list',
    close: 'Close this report',
    tools: 'Tools: {tools}',
    failed: 'Could not read the SARIF file',
  },
  unsupported:
    'Code scanning, Dependabot and secret scanning come from GitHub Advanced Security: this repository is not hosted on GitHub. A SARIF file can still be opened.',
};
