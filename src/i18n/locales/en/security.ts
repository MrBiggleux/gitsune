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
    tools: 'Tools: {tools}',
    failed: 'Could not read the SARIF file',
  },
  unsupported:
    'Code scanning, Dependabot and secret scanning come from GitHub Advanced Security: this repository is not hosted on GitHub. A SARIF file can still be opened.',
};
