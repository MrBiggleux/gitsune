# Changelog (English)

<!--
  Translation of CHANGELOG.md (written by release-please, in French): same versions, same
  sections and the same items in the same order (checked by src/lib/releaseNotes.test.ts).
  A version not translated yet is shown in French. Never edit CHANGELOG.md by hand.
-->

## 0.12.0

### ✨ New features

- **updates:** download in the background while you work, then “Restart and install”: the update is installed in place on every system, macOS and Linux packages (`.deb`, `.rpm`) included

### 🐛 Fixes

- **avatars:** the “GitHub” committer of merges made on GitHub shows GitHub’s logo, no longer the author’s avatar

### 📦 Build and dependencies

- **git:** much lighter macOS and Linux packages: the copies of `git` are gone

## 0.11.0

### ✨ New features

- **linux:** ARM64 installers (`.deb`, `.rpm`, AppImage), for instance for a Linux virtual machine on an Apple Silicon Mac

### 🐛 Fixes

- **macos:** git-credential-manager starts again once the application is signed

## 0.10.0

### ✨ New features

- **updates:** Gitsune now looks for its updates in the GitHub releases of its repository (public API, no token): the latest release with an installer for your system is offered, macOS and Linux as soon as theirs is published, with its SHA-256 checksum and signature verified, the notes of every version it brings in your language, and “View on GitHub” opening the release
- **sources:** an “Update to review” badge in the tab bar while an automatic update of a shared source is held back, opening its details; in “Automatic” mode, each source chooses what applies without review: new skills (on by default), changed allowed tools and new executables (off by default), a new hook always being held back, and an update applied automatically is reported with what it adds; Settings › Hooks gets the same Global and Specific tabs as Skills (a source’s hooks set in chosen repositories from the Deployments view)

### 📦 Build and dependencies

- **deps:** security fixes for dependencies (zlib used by libgit2, serde_json, tokio, url; vite, cross-spawn and eslint for development)
- **kit:** Bestiaire submodule updated (MPL-2.0 license)
- License changed from MIT to GPL-3.0

## 0.9.0

### ✨ New features

- Jump List (Windows) and Dock menu (macOS): right-click Gitsune’s icon for pinned and recent repositories, workspaces (shown unfolded on the home screen) and the Open a repository, Clone, Create a repository and My work tasks; on Windows it also works while Gitsune is closed, and an entry you remove does not come back (Settings › Appearance)
- **remotes:** add a remote by picking the repository from your accounts (“My repositories” tab, as when cloning; suggested name, HTTPS or SSH like the existing remotes) or by typing its URL, then fetched right away; primary remote (remote’s menu, repository settings or the add dialog, starred in the sidebar) used for pull requests, issues, “Open on…” links and host status, for instance GitHub for a repository created on Azure DevOps; the host button shows a green dot when everything is fine

### 🐛 Fixes

- **assistant:** the permission mode button only shows the mode’s icon (name and help in its tooltip)
- **assistant:** permission modes show their full name, with their help underneath
- **engine:** checkout and pull are safe while `index.lock` is held by another process (Gitsune’s background refresh, an editor’s `git status`): Gitsune waits for the lock before writing anything instead of leaving every file of the new branch in the current changes

## 0.8.0

### ✨ New features

- **assistant:** “Permissions” list in the Assistant panel, per thread: ask every time (default), accept edits (reads, searches and file edits granted automatically, commands, deletions and web access still asked) or allow everything; a request granted automatically stays in the thread (“Allowed automatically”), and switching mode answers the pending request it covers
- **commands:** each repository script picks where it runs (repository settings › Commands): automatic by its type — PowerShell (7 if installed) for a `.ps1`, cmd for a `.cmd` or a `.bat`, the twin Developer prompt of the same Visual Studio installation — or a chosen profile, for instance Visual Studio’s Developer PowerShell; shown next to the script in the Commands menu
- **commit:** “No AI” list next to the author in the commit area: Claude, GitHub Copilot, Cursor or a co-author added in Settings › Git; the message gets the matching `Co-authored-by` line, kept for the repository’s next commits until Gitsune is closed
- Hooks run with the PATH of your login shell (`node`, `npx`, `python`, `dotnet`… found even when Gitsune is started from the Dock); a commit refused by a hook shows its output and offers “Continue without hooks”, the push following after “Commit and push”. “Current changes” pinned at the top of the sidebar. Branch clean-up deletes with `-D` (branches merged by squash, by rebase or into the main branch from another branch), and deleting an unmerged branch offers “Delete anyway”. Git Flow submenu on a local branch: start a feature, bugfix, release or hotfix
- Hide a script or a command from the Commands menu, or run it as administrator (UAC on Windows, `sudo` on macOS and Linux); repository explorer: the file tree of any revision (HEAD, branch, tag, commit) with the chosen file, its blame and history, search by name, without touching the working copy
- **rebase:** interactive rebase from a commit’s menu or the palette: reorder (drag and drop, arrows, Alt+↑/↓), reword, squash, fixup or drop commits, with the `p r s f d` keys of `git rebase -i`; everything is computed in memory and applied at once (a conflict changes nothing), warning for commits already pushed

### 🐛 Fixes

- **interface:** the scrollbar of a long tree no longer shows above a dialog on a small screen (macOS)

## 0.7.1

### 🐛 Fixes

- **signing:** SSH signature found when the signer does not write it next to the buffer (1Password `op-ssh-sign` on another drive: signature awaited, read from the output, or retried in the system temporary folder)
- **signing:** SSH signature found when the signer does not write it next to the buffer
- **security:** Dependabot alerts read again (GitHub no longer accepts page numbers on them: cursor-based pagination, error 400 fixed)

### 📦 Build and dependencies

- **kit:** Dependabot alerts paginated by cursor (bestiaire#29)

## 0.7.0

### ✨ New features

- **assistant:** `GITSUNE_AI` machine rule, set by the administrator (`off` turns every AI feature off, `local` only allows the local model, without the assistant); passwords, tokens and keys masked before they are sent to the agent and in the history (“Secrets masked” badge); repository held while an agent works in the working copy (“Assistant’s work”), except for the MCP requests it makes itself

### 📦 Build and dependencies

- **publication:** publication script shared by the whole suite

## 0.6.0

### ✨ New features

- **appearance:** interface size as a percentage, or the system’s (Settings › Appearance)
- **assistant:** end-of-task actions under the thread — review the changes, commit with a prefilled message, create the PR, discard — and skills picked by typing `/` (name, scope and description)
- **assistant:** Assistant panel (✦ button, Ctrl+Shift+A): a conversation thread per repository with GitHub Copilot CLI or Claude Code running on your machine, in a worktree created for it by default; thinking, plan, tools with their diffs, permission requests, attached skills, local history and resumed sessions
- **deployments:** origin of the items placed by a rule, badge for pending changes
- External Git for transfers (Settings › Git › “Git engine”): clone, fetch and the fetch part of pull can go through the system Git or the bundled one, which resolves deltas on every core and checks out files in parallel, faster on a large repository; Gitsune provides its accounts’ credentials. Account per submodule (repository settings › Remotes), otherwise the one of the remote sharing its host and owner. Multi-selection of changed files (Ctrl, Shift, a folder of the tree) to stage, unstage or discard them together. Conflict resolver: remaining markers flagged before marking a file resolved, branch names on the “ours” and “theirs” choices, same diff options everywhere (ignored whitespace, invisible symbols, wrapping, highlighting), revision comparison with a file tree. Shared sources: skills found in `.claude/skills`, `.github/skills` and, on request, in subfolders; Copilot instructions in `.github/instructions`. Server-side enumeration shown while a clone starts. CI on demand only, Actions minutes kept for releases.
- **mcp:** write tools confirmed in Gitsune: coding assistants can ask to create a branch, check out, commit, stash, fetch, pull or push; Gitsune shows each request and nothing happens without “Allow” (off by default, Settings › AI › MCP server)
- **readme:** README when opening a repository and after a clone on Windows, Security and README headers aligned with the other views
- **readme:** README rendered after a clone, commands run after confirmation
- **repo:** details panel at the bottom, with the diff of the chosen file (like Fork)
- **repo:** one operation at a time per repository, push of any branch, branch cleanup, arrow keys in file lists and visible stashes
- **security:** what the branch changes, dependency review, SARIF from CI and markers in diffs
- **security:** Security view, GitHub Advanced Security alerts and SARIF files
- **settings:** full-height editors, handle between the editor and the .gitignore list
- **skills:** global or per-repository skills, ~/.agents/skills, sources that follow a branch
- **sources:** “Deployments” view per workspace
- **terminal:** other terminals, package.json scripts and custom commands
- **terminal:** scripts from subfolders and script files
- **toolbar:** public status of the host (badge and details), small buttons’ arrows visible
- **toolbar:** no more overlap, Git Flow under Branch, Flow and LFS states next to the branch
- **ui:** lightweight display without a graphics card or in Remote Desktop (Settings › Appearance: automatic, on, off): no blur, lighter shadows, decorative animations off; smooth typing in the commit message, the history search and the branch filter.

### 🐛 Fixes

- **external-git:** the repository’s account for credentials, chosen engine for every fetch
- **external-git:** credential helper recognized when Git starts it (empty credentials)
- **jira:** Jira Cloud tickets found again behind a corporate proxy (Zscaler…): the “local network or corporate proxy” option is offered for every site, and a site declared “Server / Data Center” that is actually Jira Cloud is still queried through the right API (the old search was removed by Atlassian, error 410); a successful connection test fetches tickets again right away.
- **stash:** greyed-out Stash button explained, every stash request traced in the log
- **stash:** content checked, nothing erased outside the stash, option to keep the changes
- **tags:** deleting a remote tag and lease check on Windows (WinHTTP)
- **tags:** deleting a remote tag on Windows (WinHTTP), 0.6.0 release notes translated

### ⚡ Performance

- **home:** summaries shown at once, changed files counted separately, index refreshed
- **stash:** untracked files excluded by default, and only when needed before an operation

### 📚 Documentation

- **help:** 0.6.0 release notes completed in English and Serbian
- **help:** 0.6.0 release notes translated into English and Serbian

## 0.5.0

### ✨ New features

- **links:** deep links gitsune:// for the other applications of the suite
- GitHub and Jira through the Bestiaire kit, GitHub sign-in with a code
- **my-work:** Jira tickets assigned to you and not done yet
- **jira:** optional Jira connector: title, status, type, priority and assignee of tickets mentioned in commits
- **compare:** compare two branches, tags, commits or stashes, and extract files into the working copy (hotfix), copy or save their patch
- **menus:** repository settings from a tab’s menu, add a remote from the Remotes section’s menu
- **repositories:** icon per repository, from the catalog or an SVG of the repository (repository settings › Appearance), shown in tabs, home and quick open
- **git-flow:** finish a feature, bugfix, release or hotfix from the branch menu
- **tabs:** tabs on the side, in a resizable panel that collapses to initials
- **remotes:** push to a chosen remote, fetch a single remote and create a pull request on its host
- **review:** side-by-side review and wrapping of long lines
- **AI:** “OpenAI-compatible” provider, taken from Kodama
- **home:** pending reviews badge and notification of new review requests
- **home:** “My work” view, branches to push and pull requests from every account
- **help:** release notes in the interface language
- **app:** automatic updates from the Bestiaire site and in-app review of organization pull requests
- **azure:** Microsoft Entra ID sign-in and Windows account; GitLab and Azure DevOps organization pull requests
- **branches:** open a branch on the host from its menu
- **branches:** remote branches already merged are flagged
- **accounts:** “Check” for Bitbucket, Azure organization not found reported
- **accounts:** repository name filter per account, for cloning and organization pull requests
- **repository:** find and repair broken references (objects missing from the clone)
- **diff:** stage, unstage or discard selected lines of a file
- **diff:** search in a file's diff and in the pull request review (Ctrl+F)
- **history:** blame, history of a file and of a line, with the originating pull request
- **AI:** GitHub account used by Copilot CLI shown
- **links:** clickable email addresses in commit messages
- **tabs:** current branch deleted on the server flagged in the tab
- **prs:** pull requests panel for a whole organization, filtered by repository name
- **publication:** publish a version yourself for the Bestiaire site
- **settings:** export and import settings to move to another machine
- **review:** file tree and whitespace options in the pull request review
- **review:** local diff of files too large for the host
- **review:** “viewed” files and resizable splitter in the pull request review
- **review:** review pull requests in Gitsune, with help from AI
- **review:** review of GitLab merge requests and Azure DevOps pull requests
- **sources:** one shared repository or one repository per resource type, in the Hooks and Skills tabs
- **stash:** changes of a stash, untracked files included, and its actions
- **worktrees:** list, create, open and delete a repository's worktrees

### 🐛 Fixes

- **submodule:** reattach a submodule whose folder lost its .git link
- **diff:** without line wrapping, horizontal scrolling of the diff and of the review (side by side included) without clipped or overlapping lines
- **diff:** with “Ignore whitespace”, Stage hunk, Discard and line selection available again: only the changes shown are taken
- **fetch:** automatic fetch no longer stuck behind a silent server or a waiting SSH agent (90 s network timeout, other tabs keep going); with several remotes, the others are fetched even when one fails, with a clear message for an unknown SSH host key
- **tabs:** with tabs on the side, notifications panel opened beside its bell and groups shown as color dots when collapsed
- **engine:** discarding files where only line endings or the encoding changed
- **signing:** SSH signing with 1Password installed from the Microsoft Store
- **app:** pre-releases recognized by release notes and updates
- **accounts:** each remote signs in with its own account
- **accounts:** issues and pull requests with the main remote's account
- **repositories:** repositories Git already trusts are accepted
- **history:** a repository with a reference to a missing object still opens
- **AI:** Copilot CLI 1.x account recognized after signing in
- **AI:** Copilot CLI sign-in with a code rather than the browser
- **engine:** a pull or branch switch that would overwrite local changes is refused
- **security:** tokens limited to HTTPS and the account's host, writes without symbolic links, checked import
- **security:** launched programs, redirects, release chain and automatic sources

### ⚡ Performance

- **surveillance:** only what changed is reloaded, spaced reloads and diff reloaded
- **interface:** narrow selectors, graph in memo and separate message area
- **interface:** long lists rendered in chunks, rows in memo
- **projects:** dragging a card without redrawing or remeasuring the others
- **engine:** tags read at once, commit detail cached and dropped when outdated
- .gitignore preview, discarding files, sources, home, merged branches and avatars
- **hosts:** bounded per-PR requests, light mode, parallel GitHub review, Bitbucket without duplicates
- **interface:** long lists virtualized, deferred filters and reloads without needless renders
- **engine:** bounded history walks, summaries in parallel and commands off the main thread

### 📦 Build and dependencies

- Bump base64

## 0.4.0 (2026-10-26)

### ✨ New features

- **agents:** Agents view — tasks of Copilot's cloud agent and Claude Code sessions
- **app:** open repositories by dragging folders onto the window
- **assist:** skills editor, spell checker and AI features switch
- **assist:** commit messages written by Claude
- **assist:** review, explanations, conflicts and the OpenAI, Gemini and Copilot providers
- **branches:** delete the remote branch or tag on the server
- **conflicts:** external merge tools and AI explanation of a branch
- **hooks:** library of hook templates (sorting C# usings and .NET projects, ticket reference, Conventional Commits, secrets…)
- **hooks:** hook scripts written with AI
- **AI:** AI features turned off by default
- **AI:** “Local model” provider (LM Studio, Ollama, Jan, llama.cpp)
- **issues:** create a GitHub project from Gitsune
- **menus:** Labels submenu and tab menu on the home screen
- repository registry and Gitsune MCP server
- **ssh:** delete an SSH key from Settings › SSH keys
- **sync:** “Fetch with pull and push” option
- **themes:** support for forced colors (Windows contrast themes)
- **themes:** high-contrast themes (dark and light)
- **ui:** colored pull and push counters, numbers centered in the badges

### 🐛 Fixes

- **home:** name given to a repository's tab used in every view
- **details:** details panel splitter stable and less constrained
- **tabs:** an opened or cloned repository no longer joins the active tab's group
- **ui:** actions without a return value now succeed with the demo engine

## 0.3.0 (2026-10-24)

### ✨ New features

- richer tab menu, open on the host, macOS signing; SSH, window and administrator terminal fixes (#25)
- common, per-workspace and per-repository rules (0.3.0) (#21)

## 0.2.0 (2026-10-23)

### ✨ New features

- **engine:** embedded Git engine (libgit2), nothing else to install on Windows, macOS and Linux
- **tabs:** tabs and tab groups (name, color, collapse), renaming and reordering with the pointer or the keyboard
- **home:** recent and pinned repositories, statistics, activity map and workspaces
- **palette:** command palette and quick open of known repositories
- **graph:** commit graph colored by branch and virtualized, with search, avatars and per-branch scope
- **graph:** Issues column and clickable ticket references in the history
- **diff:** unified or side-by-side diff, syntax highlighting, invisible characters, file tree and before/after for media
- **commit:** stage by file or by hunk, amend, commit then push, and target branch shown in the commit area
- **commit:** Conventional Commits, spell checker, message template and commit signing (OpenPGP, SSH, X.509)
- **branches:** branches, tags and stashes; merge, rebase, cherry-pick, revert and reset from the menus
- **branches:** editable tracked branch, warning when it is deleted, and detection of squash or rebase merges
- **conflicts:** conflict-by-conflict resolution assistant (ours, theirs, both, base)
- **accounts:** GitHub, Azure DevOps, GitLab and Bitbucket accounts, tokens in the system keychain, and SSH keys
- **pr:** pull requests with reviews, checks (CI) and PR stacks
- **issues:** GitHub, GitLab, Azure Boards and Bitbucket issues and boards
- **repository:** repository settings: protected and hidden branches, pull strategy, automatic fetch and messages
- **git-flow:** Git Flow, compatible with git flow
- **lfs:** Git LFS, .gitignore and .gitattributes editors
- **hooks:** hooks for Gitsune's operations, enabled one by one, and global hooks
- **sources:** shared sources of hooks, skills and instructions for the whole team
- **AI:** “AI assistants” page: instructions, skills and prompts for Claude, Copilot, Codex, Cursor…
- **clone:** hosts' “Open with…” links and URL from the clipboard
- **terminal:** terminal in the repository, as administrator on Windows
- **notifications:** notification center and error log files
- **help:** built-in help and release notes shown after an update
- **interface:** light and dark themes, resizable panels, interface in French, English and Serbian

### 🐛 Fixes

- **network:** direct HTTPS authentication (WinHTTP) and a new attempt after an interrupted transfer

### ⚡ Performance

- incremental, paginated history, status cache and views loaded on demand
