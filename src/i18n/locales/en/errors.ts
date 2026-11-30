import type { Messages } from '../../index';

export const errors: Messages['errors'] = {
  unknown: 'Unexpected error.',
  withDetail: '{message} ({detail})',
  notARepo: '“{subject}” is not a Git repository.',
  bareRepo: 'Repositories without a working tree are not supported ({subject}).',
  alreadyRepo: '“{subject}” is already a Git repository.',
  pathNotFound: 'Path not found: {subject}.',
  refNotFound: 'Reference not found: {subject}.',
  branchNotFound: 'Branch “{subject}” not found.',
  branchExists: 'Branch “{subject}” already exists.',
  invalidRefName: 'Invalid name: “{subject}”.',
  currentBranch: 'Cannot delete “{subject}”: it is the current branch.',
  notMerged: 'Branch “{subject}” is not merged into the current branch.',
  detachedHead: 'HEAD is detached: check out a branch first.',
  unbornHead: 'The repository has no commits yet.',
  nothingToCommit: 'Nothing to commit: stage some changes first.',
  emptyMessage: 'The commit message is empty.',
  noIdentity: 'Missing Git identity: set your name and email (user.name, user.email).',
  hunkNotFound: 'Hunk not found: the file has changed, refresh the view.',
  branchCheckedOut: 'Branch already checked out in another working copy ({subject}).',
  worktreeLocked: 'Worktree “{subject}” is locked: unlock it first.',
  worktreeHasChanges: 'Worktree “{subject}” has uncommitted changes.',
  noLinesSelected: 'No changed line selected.',
  linesUnsupported:
    '“{subject}” cannot be staged line by line (binary, deleted or too large file): stage it as a whole.',
  fileNotInCommit: '“{subject}” is not changed by this commit.',
  missingCommits: 'The pull request’s commits are missing from your copy: fetch first.',
  nothingToStash: 'No changes to stash.',
  stashEmpty:
    'The stash did not contain any of the current changes: it was removed, and nothing was touched in the working copy.',
  conflicts: 'Conflicts remain to be resolved.',
  localChangesWouldBeOverwritten:
    'Your local changes would be overwritten: {subject}. Commit or stash them.',
  dirtyWorktree: 'Local changes would be overwritten: commit or stash them first.',
  operationInProgress: 'An operation is already in progress: finish or abort it.',
  noOperation: 'No operation in progress.',
  unsupportedOperation:
    'This operation ({subject}) was started by another tool: finish it from the command line.',
  mergeCommit: '{subject} is not possible on a merge commit.',
  notInHistory:
    'Commit {subject} is not in the current branch’s history (following first parents).',
  tooManyCommits:
    'More than {subject} commits to rewrite: choose a more recent commit, or use a regular rebase.',
  headMoved: 'The branch changed in the meantime: reopen the interactive rebase.',
  notConflicted: '“{subject}” is not conflicted.',
  invalidSide: 'Unknown side: {subject}.',
  noUpstream: 'Branch “{subject}” has no upstream branch: push it first.',
  upstreamGone: 'Upstream branch “{subject}” no longer exists on the server.',
  notFastForward:
    '“{subject}” has diverged from the local branch: a fast-forward-only pull (pull.ff=only) neither merges nor rebases. Choose Pull (merge) or Pull (rebase).',
  noRemote: 'No remote: add one first.',
  ambiguousRemote: 'Several remotes: choose which one to use.',
  dubiousOwnership:
    'This folder belongs to another user: Git refuses to open it for security ({subject}).',
  remoteNotFound: 'Remote not found: {subject}.',
  remoteExists: 'Remote {subject} already exists.',
  rejected: 'Push rejected by the server.',
  rejectedNonFastForward:
    'Rejected: the remote branch has commits you don’t have locally (fetch first).',
  staleLease: 'The remote branch changed since your last fetch: fetch before forcing.',
  authFailed: 'Authentication rejected by {subject}: add an account with a token.',
  sshKey:
    'No SSH key accepted by {subject}: add your key to the SSH agent or link it to an account.',
  sshHostKey:
    'Unknown or changed SSH host key for {subject}: connect once from a terminal (`ssh -T git@{subject}`) to save it in ~/.ssh/known_hosts, after checking its fingerprint.',
  certificate: 'Certificate rejected ({subject}).',
  network: 'Network error ({subject}).',
  transportInterrupted:
    'The connection to {subject} was cut during the transfer (unexpected end of stream). This is often temporary (network, VPN, proxy): try again.',
  destinationExists: 'Folder “{subject}” already exists and is not empty.',
  flowNotEnabled: 'Git Flow is not enabled in this repository.',
  flowSameBranches: 'The production and development branches must be different.',
  flowSupportFinish: 'A support branch cannot be finished.',
  nameRequired: 'Enter a name.',
  invalidPattern: 'Invalid pattern: “{subject}”.',
  gitUnavailable: 'Git not found: Git LFS needs it (bundled or installed).',
  lfsUnavailable: 'Git LFS not found.',
  hookFailed: 'The {subject} hook rejected the operation.',
  hookExists: 'Different hooks already exist: {subject}.',
  noHooks: 'No hooks in “{subject}”.',
  commandFailed: 'Command “{subject}” failed.',
  terminalNotFound: 'No terminal found: set its command in the settings (Git › Terminal).',
  invalidKeyName: 'Invalid key name: “{subject}”.',
  keyExists: 'Key “{subject}” already exists.',
  sshKeyFailed: 'Could not create the SSH key.',
  signingFailed:
    'Could not sign the commit with {subject}. Check the signing key (repository settings › Signing).',
  keyringUnavailable: 'The system keychain is unavailable.',
  accountNotFound: 'Account not found: {subject}.',
  missingToken: 'No token for account “{subject}”: add one.',
  accountLabelRequired: 'Give the account a name.',
  accountHostRequired: 'Enter the Git server host.',
  emptyComment: 'The comment is empty.',
  ownPullRequest:
    'You cannot approve or request changes on your own pull request: comment on it instead.',
  azureOrganizationRequired: 'Enter the Azure DevOps organization.',
  azureOrganizationNotFound:
    'The Azure DevOps organization “{subject}” does not exist: check its name (the one in the dev.azure.com/… address).',
  authModeUnsupported:
    'This sign-in mode is not possible here: Microsoft Entra ID for dev.azure.com, Windows account for an Azure DevOps Server.',
  windowsAuthUnsupported:
    'The integrated Windows account is only available on Windows: use a personal access token (PAT) on this system.',
  windowsAuthRejected:
    '{subject} rejects your Windows account: check your rights on the server, or use a personal access token (PAT).',
  insecureUrl: 'Unencrypted address refused ({subject}): the server must be reached over HTTPS.',
  signInExpired:
    'Microsoft sign-in expired for “{subject}”: sign the account in again (Accounts › Sign in with Microsoft).',
  signInDenied: 'Microsoft sign-in denied (by you or by the tenant administrator).',
  signInFailed: 'Microsoft sign-in failed.',
  updateFailed: 'The update failed.',
  updateChecksum:
    'The downloaded file ({subject}) does not match the published one: it was not installed.',
  updateSignature: 'The update’s signature is missing or invalid: it was not installed.',
  executableFile:
    '“{subject}” is a program: Gitsune does not open it, it can only show it in its folder.',
  mergeToolNotSet: 'No merge tool chosen: Settings › Git.',
  programNotApproved:
    'Program not allowed ({subject}): accept it in the system confirmation, or change it in Settings.',
  superseded: 'Request replaced by a newer one.',
  tokenRejected: 'Token rejected by {subject}: it is invalid or expired.',
  forbidden: 'Access denied by {subject}: the token lacks permissions.',
  providerNotFound: 'Not found on {subject}: check the host, organization or token permissions.',
  invalidUrl: 'Invalid address: “{subject}”.',
  ssoRequired:
    'SAML-protected organization ({subject}): authorize the token for this organization (GitHub › Settings › Tokens › Configure SSO), then try again.',
  rateLimited: 'Rate limit reached on {subject}: try again in a few minutes.',
  blocked:
    'Local or private address refused ({subject}): for a server on the local network, check “Server on the local network” in its settings.',
  issueNotFound: '{subject} not found, or not visible to this account.',
  pullRequestNotFound: 'Pull request {subject} not found, or not visible to this account.',
  deviceCodeExpired: 'The sign-in code expired: start again.',
  authorizationDenied: 'Sign-in denied on the GitHub page.',
  deviceFlowDisabled: 'Sign-in with a code is unavailable: use a personal access token.',
  providerApi: '{subject} returned an error.',
  timeout: '{subject} is not responding (timeout).',
  unsupportedProvider: 'Not supported for {subject}.',
  missingScope: 'The token lacks the required “{subject}” scope.',
  issuesDisabled:
    'The issue tracker is disabled for {subject}: enable it in the repository settings on the host.',
  unsafePath: 'Path not allowed: {subject} (it must stay inside the working tree, outside .git).',
  fileTooLarge: 'File too large to be edited here: {subject}.',
  invalidSarif: 'Unreadable SARIF file: {subject}',
  downloadTooLarge: 'Download too large: {subject}',
  notText: '{subject} is not a text file.',
  noRelease:
    'No published version in “{subject}”: a vX.Y.Z tag is needed (or choose the continuous channel).',
  sourceUnavailable: 'Source folder unavailable: {subject}. The last local copy is still used.',
  foreignPath: '“{subject}” already exists and was not created by Gitsune: it is left untouched.',
  locallyModified:
    '“{subject}” was modified since it was deployed: choose which version to keep first.',
  managedBlock:
    'Malformed managed block tags in “{subject}” (<!-- gitsune:begin … --> without an end…): fix them by hand.',
  hooksPathInUse:
    'core.hooksPath already points to “{subject}”: remove that setting (Repository settings › Hooks) or deploy the hooks in shared mode.',
  invalidSkillName:
    'Skill name refused: “{subject}” (lowercase letters, digits and hyphens, 64 characters at most).',
  sourceSkill: 'This skill comes from the shared source “{subject}”: edit it in the source.',
  sourceHooks: 'These hooks come from the shared source “{subject}”: edit them in the source.',
  aiKeyMissing: 'No API key for {subject}: add it in Settings › AI.',
  aiKeyRejected: '{subject} rejected the API key: check it in Settings › AI.',
  aiBusy: '{subject} is overloaded or the rate limit is reached: try again in a moment.',
  aiRefused: 'The model declined to answer ({subject}).',
  aiServerUnreachable:
    'The local model server does not answer at “{subject}”: start it (LM Studio: Developer › Start Server; Ollama: open the app) or fix the address in Settings › AI.',
  aiModelMissing:
    'Model “{subject}” was not found: choose another one in Settings › AI (local server: download or load it).',
  aiContextExceeded:
    'The request exceeds the context window of {subject}: send fewer changes, or raise it in the local server (LM Studio: Context Length; Ollama: num_ctx).',
  aiProvider: 'Error from the AI service {subject}.',
  aiDisabled:
    'AI features are turned off on this machine by the {subject} rule (set by your administrator; `local` only allows the local model, without coding agents).',
  agentTasksDenied:
    'GitHub denies access to Copilot agent tasks ({subject}): this needs a fine-grained (or GitHub App) token with the “Agent tasks” permission, a Copilot plan that includes the cloud agent, and the agent enabled for this repository.',
  claudeMissing:
    'Claude Code was not found: install the `claude` CLI (claude.ai/code), sign in with `claude auth login`, then try again.',
  copilotMissing:
    'GitHub Copilot CLI was not found: install it (see Settings › AI), then restart Gitsune.',
  copilotLogin:
    'GitHub Copilot CLI is not signed in: use “Sign in” in Settings › AI, or run `copilot login` in a terminal.',
  locked: 'The repository is locked by another program (.lock file).',
  alreadyExists: 'Already exists.',
  notFound: 'Not found.',
  io: 'Input/output error.',
  task: 'Task interrupted.',
  git: 'Git error.',
};
