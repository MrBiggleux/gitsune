# Changelog (English)

<!--
  Translation of CHANGELOG.md (written by release-please, in French): same versions, same
  sections and the same items in the same order (checked by src/lib/releaseNotes.test.ts).
  A version not translated yet is shown in French. Never edit CHANGELOG.md by hand.
-->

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
