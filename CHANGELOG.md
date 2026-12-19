# Changelog

## [0.13.0](https://github.com/MrBiggleux/gitsune/compare/v0.12.0...v0.13.0) (2026-12-19)


### ✨ New features

* **help:** release notes in English, translated into French and Serbian ([#147](https://github.com/MrBiggleux/gitsune/issues/147)) ([4bda379](https://github.com/MrBiggleux/gitsune/commit/4bda379120e8beb5bb5a63095f5b268430e5709f))

## [0.12.0](https://github.com/MrBiggleux/gitsune/compare/v0.11.0...v0.12.0) (2026-12-18)


### ✨ New features

* **updates:** download in the background while you work, then “Restart and install”: the update is installed in place on every system, macOS and Linux packages (`.deb`, `.rpm`) included ([#142](https://github.com/MrBiggleux/gitsune/issues/142)) ([c03e624](https://github.com/MrBiggleux/gitsune/commit/c03e624455843a9bccfa30f1de7a2ef9cfa68ef4))


### 🐛 Fixes

* **avatars:** the “GitHub” committer of merges made on GitHub shows GitHub’s logo, no longer the author’s avatar ([#143](https://github.com/MrBiggleux/gitsune/issues/143)) ([0c86d3c](https://github.com/MrBiggleux/gitsune/commit/0c86d3c4329e73aa1093417cb24f821e04485192))


### 📦 Build and dependencies

* **git:** much lighter macOS and Linux packages: the copies of `git` are gone ([#141](https://github.com/MrBiggleux/gitsune/issues/141)) ([52a39c3](https://github.com/MrBiggleux/gitsune/commit/52a39c367634d13ce0fd516de790d5b81ac9f581))

## [0.11.0](https://github.com/MrBiggleux/gitsune/compare/v0.10.0...v0.11.0) (2026-12-18)


### ✨ New features

* **linux:** ARM64 installers (`.deb`, `.rpm`, AppImage), for instance for a Linux virtual machine on an Apple Silicon Mac ([#139](https://github.com/MrBiggleux/gitsune/issues/139)) ([d5ffc0c](https://github.com/MrBiggleux/gitsune/commit/d5ffc0c465a15f44db9919b76a0cdc868fb82068))


### 🐛 Fixes

* **macos:** git-credential-manager starts again once the application is signed ([#136](https://github.com/MrBiggleux/gitsune/issues/136)) ([def6ea1](https://github.com/MrBiggleux/gitsune/commit/def6ea16c1c05c04d5a0f94f50ee33061859e5c4))

## [0.10.0](https://github.com/MrBiggleux/gitsune/compare/v0.9.0...v0.10.0) (2026-12-18)


### ✨ New features

* **updates:** Gitsune now looks for its updates in the GitHub releases of its repository (public API, no token): the latest release with an installer for your system is offered, macOS and Linux as soon as theirs is published, with its SHA-256 checksum and signature verified, the notes of every version it brings in your language, and “View on GitHub” opening the release ([#127](https://github.com/MrBiggleux/gitsune/issues/127)) ([805f454](https://github.com/MrBiggleux/gitsune/commit/805f454a4ae9a04a8fa8818c6ea630084fbf6106))
* **sources:** an “Update to review” badge in the tab bar while an automatic update of a shared source is held back, opening its details; in “Automatic” mode, each source chooses what applies without review: new skills (on by default), changed allowed tools and new executables (off by default), a new hook always being held back, and an update applied automatically is reported with what it adds; Settings › Hooks gets the same Global and Specific tabs as Skills (a source’s hooks set in chosen repositories from the Deployments view) ([#119](https://github.com/MrBiggleux/gitsune/issues/119)) ([7bf6ac4](https://github.com/MrBiggleux/gitsune/commit/7bf6ac42a92341f1806270049af7732f6d0f7862))


### 📦 Build and dependencies

* **deps:** security fixes for dependencies (zlib used by libgit2, serde_json, tokio, url; vite, cross-spawn and eslint for development) ([#126](https://github.com/MrBiggleux/gitsune/issues/126)) ([b96b1b7](https://github.com/MrBiggleux/gitsune/commit/b96b1b757cafab7645fd732328f5bb0d55d0acc4))
* **kit:** Bestiaire submodule updated (MPL-2.0 license) ([#130](https://github.com/MrBiggleux/gitsune/issues/130)) ([4203875](https://github.com/MrBiggleux/gitsune/commit/420387585ca5d0d3af34e75c6bf619ccb98e4d60))
* License changed from MIT to GPL-3.0 ([#124](https://github.com/MrBiggleux/gitsune/issues/124)) ([5f130bb](https://github.com/MrBiggleux/gitsune/commit/5f130bba7dbd976606db9eb67bb39c0f329d9843))

## [0.9.0](https://github.com/MrBiggleux/gitsune/compare/v0.8.0...v0.9.0) (2026-12-11)


### ✨ New features

* Jump List (Windows) and Dock menu (macOS): right-click Gitsune’s icon for pinned and recent repositories, workspaces (shown unfolded on the home screen) and the Open a repository, Clone, Create a repository and My work tasks; on Windows it also works while Gitsune is closed, and an entry you remove does not come back (Settings › Appearance) ([#113](https://github.com/MrBiggleux/gitsune/issues/113)) ([c4bb75e](https://github.com/MrBiggleux/gitsune/commit/c4bb75e41afe0ccb5f057e567c0f565f123ad544))
* **remotes:** add a remote by picking the repository from your accounts (“My repositories” tab, as when cloning; suggested name, HTTPS or SSH like the existing remotes) or by typing its URL, then fetched right away; primary remote (remote’s menu, repository settings or the add dialog, starred in the sidebar) used for pull requests, issues, “Open on…” links and host status, for instance GitHub for a repository created on Azure DevOps; the host button shows a green dot when everything is fine ([#114](https://github.com/MrBiggleux/gitsune/issues/114)) ([f5aa46c](https://github.com/MrBiggleux/gitsune/commit/f5aa46cbc8300f5715920761660ded13bdcb0202))


### 🐛 Fixes

* **assistant:** the permission mode button only shows the mode’s icon (name and help in its tooltip) ([#116](https://github.com/MrBiggleux/gitsune/issues/116)) ([8e5983a](https://github.com/MrBiggleux/gitsune/commit/8e5983ad1961fc4995ae32f1cdc53c547a20e994))
* **assistant:** permission modes show their full name, with their help underneath ([#115](https://github.com/MrBiggleux/gitsune/issues/115)) ([244cdb0](https://github.com/MrBiggleux/gitsune/commit/244cdb0abce9ebce5fc5673a8348f8b639b5ac28))
* **engine:** checkout and pull are safe while `index.lock` is held by another process (Gitsune’s background refresh, an editor’s `git status`): Gitsune waits for the lock before writing anything instead of leaving every file of the new branch in the current changes ([#111](https://github.com/MrBiggleux/gitsune/issues/111)) ([7fd2f5f](https://github.com/MrBiggleux/gitsune/commit/7fd2f5f1137ded728252a2a2e5d554c3f646dee4))

## [0.8.0](https://github.com/MrBiggleux/gitsune/compare/v0.7.1...v0.8.0) (2026-12-02)


### ✨ New features

* **assistant:** “Permissions” list in the Assistant panel, per thread: ask every time (default), accept edits (reads, searches and file edits granted automatically, commands, deletions and web access still asked) or allow everything; a request granted automatically stays in the thread (“Allowed automatically”), and switching mode answers the pending request it covers ([#109](https://github.com/MrBiggleux/gitsune/issues/109)) ([a3c28e7](https://github.com/MrBiggleux/gitsune/commit/a3c28e7fe8a25774761aa4a5f53579a924510985))
* **commands:** each repository script picks where it runs (repository settings › Commands): automatic by its type — PowerShell (7 if installed) for a `.ps1`, cmd for a `.cmd` or a `.bat`, the twin Developer prompt of the same Visual Studio installation — or a chosen profile, for instance Visual Studio’s Developer PowerShell; shown next to the script in the Commands menu ([#107](https://github.com/MrBiggleux/gitsune/issues/107)) ([ce78d67](https://github.com/MrBiggleux/gitsune/commit/ce78d67e5deee4ba84338abebe86ada820b8c6c5))
* **commit:** “No AI” list next to the author in the commit area: Claude, GitHub Copilot, Cursor or a co-author added in Settings › Git; the message gets the matching `Co-authored-by` line, kept for the repository’s next commits until Gitsune is closed ([#105](https://github.com/MrBiggleux/gitsune/issues/105)) ([8e45a42](https://github.com/MrBiggleux/gitsune/commit/8e45a4254b5ab34f9e8a2b2cc5f315a64ee75492))
* Hooks run with the PATH of your login shell (`node`, `npx`, `python`, `dotnet`… found even when Gitsune is started from the Dock); a commit refused by a hook shows its output and offers “Continue without hooks”, the push following after “Commit and push”. “Current changes” pinned at the top of the sidebar. Branch clean-up deletes with `-D` (branches merged by squash, by rebase or into the main branch from another branch), and deleting an unmerged branch offers “Delete anyway”. Git Flow submenu on a local branch: start a feature, bugfix, release or hotfix ([#104](https://github.com/MrBiggleux/gitsune/issues/104)) ([a62760c](https://github.com/MrBiggleux/gitsune/commit/a62760c3c44738a1c2202ea95a6cb8568a89cc02))
* Hide a script or a command from the Commands menu, or run it as administrator (UAC on Windows, `sudo` on macOS and Linux); repository explorer: the file tree of any revision (HEAD, branch, tag, commit) with the chosen file, its blame and history, search by name, without touching the working copy ([#101](https://github.com/MrBiggleux/gitsune/issues/101)) ([8bea557](https://github.com/MrBiggleux/gitsune/commit/8bea55732173d73abcb5138d3b8e1ffe5738a4d6))
* **rebase:** interactive rebase from a commit’s menu or the palette: reorder (drag and drop, arrows, Alt+↑/↓), reword, squash, fixup or drop commits, with the `p r s f d` keys of `git rebase -i`; everything is computed in memory and applied at once (a conflict changes nothing), warning for commits already pushed ([#103](https://github.com/MrBiggleux/gitsune/issues/103)) ([756e4ef](https://github.com/MrBiggleux/gitsune/commit/756e4ef2c5a7726cc38881074d40e2eb2bf35efe))


### 🐛 Fixes

* **interface:** the scrollbar of a long tree no longer shows above a dialog on a small screen (macOS) ([#106](https://github.com/MrBiggleux/gitsune/issues/106)) ([5d4b316](https://github.com/MrBiggleux/gitsune/commit/5d4b31663504b3d0d861eaaf25473cf56aaddfff))

## [0.7.1](https://github.com/MrBiggleux/gitsune/compare/v0.7.0...v0.7.1) (2026-11-27)


### 🐛 Fixes

* **signing:** SSH signature found when the signer does not write it next to the buffer (1Password `op-ssh-sign` on another drive: signature awaited, read from the output, or retried in the system temporary folder) ([6411192](https://github.com/MrBiggleux/gitsune/commit/6411192cf359855e1962db37263162a32870a6e9))
* **signing:** SSH signature found when the signer does not write it next to the buffer ([01b1516](https://github.com/MrBiggleux/gitsune/commit/01b1516a776a5bfc3363c2ce118de8d3aa95a08f))
* **security:** Dependabot alerts read again (GitHub no longer accepts page numbers on them: cursor-based pagination, error 400 fixed) ([21151ad](https://github.com/MrBiggleux/gitsune/commit/21151adfb99aa3c91740520da008b57e543f1b08))


### 📦 Build and dependencies

* **kit:** Dependabot alerts paginated by cursor (bestiaire#29) ([3d87793](https://github.com/MrBiggleux/gitsune/commit/3d87793c91565d54ce943b2e77d33415b74d69d2))

## [0.7.0](https://github.com/MrBiggleux/gitsune/compare/v0.6.0...v0.7.0) (2026-11-27)


### ✨ New features

* **assistant:** `GITSUNE_AI` machine rule, set by the administrator (`off` turns every AI feature off, `local` only allows the local model, without the assistant); passwords, tokens and keys masked before they are sent to the agent and in the history (“Secrets masked” badge); repository held while an agent works in the working copy (“Assistant’s work”), except for the MCP requests it makes itself ([#92](https://github.com/MrBiggleux/gitsune/issues/92)) ([acfdd5b](https://github.com/MrBiggleux/gitsune/commit/acfdd5bd5ae5e37aa6652839bee54b1516074ac4))


### 📦 Build and dependencies

* **publication:** publication script shared by the whole suite ([#95](https://github.com/MrBiggleux/gitsune/issues/95)) ([7ec159b](https://github.com/MrBiggleux/gitsune/commit/7ec159b501e6f685ffaf5cdc2e1c8e75be22b69d))

## [0.6.0](https://github.com/MrBiggleux/gitsune/compare/v0.5.0...v0.6.0) (2026-11-25)


### ✨ New features

* **appearance:** interface size as a percentage, or the system’s (Settings › Appearance) ([#68](https://github.com/MrBiggleux/gitsune/issues/68)) ([690f2ca](https://github.com/MrBiggleux/gitsune/commit/690f2ca7ffb5bdd6a997c33f6a83bb7a243de089))
* **assistant:** end-of-task actions under the thread — review the changes, commit with a prefilled message, create the PR, discard — and skills picked by typing `/` (name, scope and description) ([#88](https://github.com/MrBiggleux/gitsune/issues/88)) ([743f616](https://github.com/MrBiggleux/gitsune/commit/743f616abef320c6e726eed17ece2ae3843d94cc))
* **assistant:** Assistant panel (✦ button, Ctrl+Shift+A): a conversation thread per repository with GitHub Copilot CLI or Claude Code running on your machine, in a worktree created for it by default; thinking, plan, tools with their diffs, permission requests, attached skills, local history and resumed sessions ([#87](https://github.com/MrBiggleux/gitsune/issues/87)) ([679f431](https://github.com/MrBiggleux/gitsune/commit/679f4319442c8bb260751045646cb26ea330a68f))
* **deployments:** origin of the items placed by a rule, badge for pending changes ([#65](https://github.com/MrBiggleux/gitsune/issues/65)) ([ce72f8b](https://github.com/MrBiggleux/gitsune/commit/ce72f8bf47f889e22b89e8f893f44a680160925e))
* External Git for transfers (Settings › Git › “Git engine”): clone, fetch and the fetch part of pull can go through the system Git or the bundled one, which resolves deltas on every core and checks out files in parallel, faster on a large repository; Gitsune provides its accounts’ credentials. Account per submodule (repository settings › Remotes), otherwise the one of the remote sharing its host and owner. Multi-selection of changed files (Ctrl, Shift, a folder of the tree) to stage, unstage or discard them together. Conflict resolver: remaining markers flagged before marking a file resolved, branch names on the “ours” and “theirs” choices, same diff options everywhere (ignored whitespace, invisible symbols, wrapping, highlighting), revision comparison with a file tree. Shared sources: skills found in `.claude/skills`, `.github/skills` and, on request, in subfolders; Copilot instructions in `.github/instructions`. Server-side enumeration shown while a clone starts. CI on demand only, Actions minutes kept for releases. ([#60](https://github.com/MrBiggleux/gitsune/issues/60)) ([7fafcd0](https://github.com/MrBiggleux/gitsune/commit/7fafcd0b6e1ab2c8a633b6360939ee82696bb35b))
* **mcp:** write tools confirmed in Gitsune: coding assistants can ask to create a branch, check out, commit, stash, fetch, pull or push; Gitsune shows each request and nothing happens without “Allow” (off by default, Settings › AI › MCP server) ([#89](https://github.com/MrBiggleux/gitsune/issues/89)) ([bd852dd](https://github.com/MrBiggleux/gitsune/commit/bd852dd485d07bddb915cee494f3590304b7d37a))
* **readme:** README when opening a repository and after a clone on Windows, Security and README headers aligned with the other views ([#86](https://github.com/MrBiggleux/gitsune/issues/86)) ([b9bb44f](https://github.com/MrBiggleux/gitsune/commit/b9bb44fccad9cc0bd9d199baa22c11dc533ddec0))
* **readme:** README rendered after a clone, commands run after confirmation ([#85](https://github.com/MrBiggleux/gitsune/issues/85)) ([f022ebe](https://github.com/MrBiggleux/gitsune/commit/f022ebefd4cf8962347510748189e28c9d08e87f))
* **repo:** details panel at the bottom, with the diff of the chosen file (like Fork) ([#76](https://github.com/MrBiggleux/gitsune/issues/76)) ([ec76e42](https://github.com/MrBiggleux/gitsune/commit/ec76e425b63f4644deb843f073b4a2df55743a42))
* **repo:** one operation at a time per repository, push of any branch, branch cleanup, arrow keys in file lists and visible stashes ([#81](https://github.com/MrBiggleux/gitsune/issues/81)) ([a41c62e](https://github.com/MrBiggleux/gitsune/commit/a41c62eae7c7396f8ff41d25cac70ea2a3e37089))
* **security:** what the branch changes, dependency review, SARIF from CI and markers in diffs ([#80](https://github.com/MrBiggleux/gitsune/issues/80)) ([aa87a3d](https://github.com/MrBiggleux/gitsune/commit/aa87a3d4ccb22a9a8a418986f891acf3883271c8))
* **security:** Security view, GitHub Advanced Security alerts and SARIF files ([#79](https://github.com/MrBiggleux/gitsune/issues/79)) ([6aace2f](https://github.com/MrBiggleux/gitsune/commit/6aace2f8ac1d1e01a2e82e7ff6efc24d4fdff647))
* **settings:** full-height editors, handle between the editor and the .gitignore list ([#69](https://github.com/MrBiggleux/gitsune/issues/69)) ([38d7776](https://github.com/MrBiggleux/gitsune/commit/38d7776c5945d7695c79a8106f49da98b32b8a0e))
* **skills:** global or per-repository skills, ~/.agents/skills, sources that follow a branch ([#67](https://github.com/MrBiggleux/gitsune/issues/67)) ([70d9a2e](https://github.com/MrBiggleux/gitsune/commit/70d9a2e1d6d99302ca3d3e8cb3c1d9567ad35eb8))
* **sources:** “Deployments” view per workspace ([3af5754](https://github.com/MrBiggleux/gitsune/commit/3af575465b55eb4ee45c4c3cf9a2a9385ace3f36))
* **terminal:** other terminals, package.json scripts and custom commands ([#70](https://github.com/MrBiggleux/gitsune/issues/70)) ([78326ae](https://github.com/MrBiggleux/gitsune/commit/78326aed8f980f2a2ccb4a55bddd6bb969026fc0))
* **terminal:** scripts from subfolders and script files ([#73](https://github.com/MrBiggleux/gitsune/issues/73)) ([c573c9f](https://github.com/MrBiggleux/gitsune/commit/c573c9ff41f61811a708fc17309284788fbe2f10))
* **toolbar:** public status of the host (badge and details), small buttons’ arrows visible ([#84](https://github.com/MrBiggleux/gitsune/issues/84)) ([257d4ea](https://github.com/MrBiggleux/gitsune/commit/257d4ea5a3f0f01ba95e0b9007c2dfc1932c9968))
* **toolbar:** no more overlap, Git Flow under Branch, Flow and LFS states next to the branch ([#78](https://github.com/MrBiggleux/gitsune/issues/78)) ([a9560e5](https://github.com/MrBiggleux/gitsune/commit/a9560e54ad21b595b4b807458e7b49ae217ac0c9))
* **ui:** lightweight display without a graphics card or in Remote Desktop (Settings › Appearance: automatic, on, off): no blur, lighter shadows, decorative animations off; smooth typing in the commit message, the history search and the branch filter. ([#62](https://github.com/MrBiggleux/gitsune/issues/62)) ([45a077a](https://github.com/MrBiggleux/gitsune/commit/45a077a38b99707a2013a2b4d6a7c170da1b6613))


### 🐛 Fixes

* **external-git:** the repository’s account for credentials, chosen engine for every fetch ([#71](https://github.com/MrBiggleux/gitsune/issues/71)) ([a7e1389](https://github.com/MrBiggleux/gitsune/commit/a7e138919ad461b8627c76ec6a458500bc7f7c71))
* **external-git:** credential helper recognized when Git starts it (empty credentials) ([#72](https://github.com/MrBiggleux/gitsune/issues/72)) ([0f391b9](https://github.com/MrBiggleux/gitsune/commit/0f391b97634af8f14b14e99112ba5395ff74ee39))
* **jira:** Jira Cloud tickets found again behind a corporate proxy (Zscaler…): the “local network or corporate proxy” option is offered for every site, and a site declared “Server / Data Center” that is actually Jira Cloud is still queried through the right API (the old search was removed by Atlassian, error 410); a successful connection test fetches tickets again right away. ([#58](https://github.com/MrBiggleux/gitsune/issues/58)) ([3a9b17e](https://github.com/MrBiggleux/gitsune/commit/3a9b17e1af19d08d476c33bff08fd7d9ac5c3c01))
* **stash:** greyed-out Stash button explained, every stash request traced in the log ([#82](https://github.com/MrBiggleux/gitsune/issues/82)) ([474b738](https://github.com/MrBiggleux/gitsune/commit/474b738c45f87275cf835aeb936c689814cd661b))
* **stash:** content checked, nothing erased outside the stash, option to keep the changes ([#75](https://github.com/MrBiggleux/gitsune/issues/75)) ([bad00ec](https://github.com/MrBiggleux/gitsune/commit/bad00ecfce308810772c6d084c07632d9e0645ae))
* **tags:** deleting a remote tag and lease check on Windows (WinHTTP) ([880e70b](https://github.com/MrBiggleux/gitsune/commit/880e70bd93b75807219102e23c2fe0b38915291e))
* **tags:** deleting a remote tag on Windows (WinHTTP), 0.6.0 release notes translated ([#63](https://github.com/MrBiggleux/gitsune/issues/63)) ([9cdb825](https://github.com/MrBiggleux/gitsune/commit/9cdb8256aaf505ea757ef63d20d109bcec9df442))


### ⚡ Performance

* **home:** summaries shown at once, changed files counted separately, index refreshed ([#74](https://github.com/MrBiggleux/gitsune/issues/74)) ([a13c7c7](https://github.com/MrBiggleux/gitsune/commit/a13c7c7175549886ec22d987aa621c147dd3e4e7))
* **stash:** untracked files excluded by default, and only when needed before an operation ([#83](https://github.com/MrBiggleux/gitsune/issues/83)) ([39de5e4](https://github.com/MrBiggleux/gitsune/commit/39de5e4744e83858842d54c6b58ff5fe7ccd6090))


### 📚 Documentation

* **help:** 0.6.0 release notes completed in English and Serbian ([#90](https://github.com/MrBiggleux/gitsune/issues/90)) ([eb53a70](https://github.com/MrBiggleux/gitsune/commit/eb53a70100aff0f49eccd3d4de04ccaae830ff95))
* **help:** 0.6.0 release notes translated into English and Serbian ([bccc321](https://github.com/MrBiggleux/gitsune/commit/bccc3219ff507a1cbf73d651d24bbb1b2395626b))

## [0.5.0](https://github.com/MrBiggleux/gitsune/compare/v0.4.0...v0.5.0) (2026-11-05)


### ✨ New features

* **links:** deep links gitsune:// for the other applications of the suite ([fda33ee](https://github.com/MrBiggleux/gitsune/commit/fda33ee2a71f55faf3af556a138b95f058b64152))
* GitHub and Jira through the Bestiaire kit, GitHub sign-in with a code ([fda33ee](https://github.com/MrBiggleux/gitsune/commit/fda33ee2a71f55faf3af556a138b95f058b64152))
* **my-work:** Jira tickets assigned to you and not done yet ([fda33ee](https://github.com/MrBiggleux/gitsune/commit/fda33ee2a71f55faf3af556a138b95f058b64152))
* **jira:** optional Jira connector: title, status, type, priority and assignee of tickets mentioned in commits ([fda33ee](https://github.com/MrBiggleux/gitsune/commit/fda33ee2a71f55faf3af556a138b95f058b64152))
* **compare:** compare two branches, tags, commits or stashes, and extract files into the working copy (hotfix), copy or save their patch ([fda33ee](https://github.com/MrBiggleux/gitsune/commit/fda33ee2a71f55faf3af556a138b95f058b64152))
* **menus:** repository settings from a tab’s menu, add a remote from the Remotes section’s menu ([fda33ee](https://github.com/MrBiggleux/gitsune/commit/fda33ee2a71f55faf3af556a138b95f058b64152))
* **repositories:** icon per repository, from the catalog or an SVG of the repository (repository settings › Appearance), shown in tabs, home and quick open ([fda33ee](https://github.com/MrBiggleux/gitsune/commit/fda33ee2a71f55faf3af556a138b95f058b64152))
* **git-flow:** finish a feature, bugfix, release or hotfix from the branch menu ([9ccb2c9](https://github.com/MrBiggleux/gitsune/commit/9ccb2c9d3ea06db0753b7c2001b5df9e189c7f95))
* **tabs:** tabs on the side, in a resizable panel that collapses to initials ([fda33ee](https://github.com/MrBiggleux/gitsune/commit/fda33ee2a71f55faf3af556a138b95f058b64152))
* **remotes:** push to a chosen remote, fetch a single remote and create a pull request on its host ([fda33ee](https://github.com/MrBiggleux/gitsune/commit/fda33ee2a71f55faf3af556a138b95f058b64152))
* **review:** side-by-side review and wrapping of long lines ([fda33ee](https://github.com/MrBiggleux/gitsune/commit/fda33ee2a71f55faf3af556a138b95f058b64152))
* **AI:** “OpenAI-compatible” provider, taken from Kodama ([ae9906a](https://github.com/MrBiggleux/gitsune/commit/ae9906a0e94ba2e57ed628af4751d34c932b5e07))
* **home:** pending reviews badge and notification of new review requests ([fda33ee](https://github.com/MrBiggleux/gitsune/commit/fda33ee2a71f55faf3af556a138b95f058b64152))
* **home:** “My work” view, branches to push and pull requests from every account ([fda33ee](https://github.com/MrBiggleux/gitsune/commit/fda33ee2a71f55faf3af556a138b95f058b64152))
* **help:** release notes in the interface language ([ae9906a](https://github.com/MrBiggleux/gitsune/commit/ae9906a0e94ba2e57ed628af4751d34c932b5e07))
* **app:** automatic updates from the Bestiaire site and in-app review of organization pull requests ([9ccb2c9](https://github.com/MrBiggleux/gitsune/commit/9ccb2c9d3ea06db0753b7c2001b5df9e189c7f95))
* **azure:** Microsoft Entra ID sign-in and Windows account; GitLab and Azure DevOps organization pull requests ([fda33ee](https://github.com/MrBiggleux/gitsune/commit/fda33ee2a71f55faf3af556a138b95f058b64152))
* **branches:** open a branch on the host from its menu ([fda33ee](https://github.com/MrBiggleux/gitsune/commit/fda33ee2a71f55faf3af556a138b95f058b64152))
* **branches:** remote branches already merged are flagged ([36e18ba](https://github.com/MrBiggleux/gitsune/commit/36e18ba3078bc9ff2a732300986d63f0155e0fc8))
* **accounts:** “Check” for Bitbucket, Azure organization not found reported ([9ccb2c9](https://github.com/MrBiggleux/gitsune/commit/9ccb2c9d3ea06db0753b7c2001b5df9e189c7f95))
* **accounts:** repository name filter per account, for cloning and organization pull requests ([fda33ee](https://github.com/MrBiggleux/gitsune/commit/fda33ee2a71f55faf3af556a138b95f058b64152))
* **repository:** find and repair broken references (objects missing from the clone) ([9ccb2c9](https://github.com/MrBiggleux/gitsune/commit/9ccb2c9d3ea06db0753b7c2001b5df9e189c7f95))
* **diff:** stage, unstage or discard selected lines of a file ([ae9906a](https://github.com/MrBiggleux/gitsune/commit/ae9906a0e94ba2e57ed628af4751d34c932b5e07))
* **diff:** search in a file's diff and in the pull request review (Ctrl+F) ([9ccb2c9](https://github.com/MrBiggleux/gitsune/commit/9ccb2c9d3ea06db0753b7c2001b5df9e189c7f95))
* **history:** blame, history of a file and of a line, with the originating pull request ([fda33ee](https://github.com/MrBiggleux/gitsune/commit/fda33ee2a71f55faf3af556a138b95f058b64152))
* **AI:** GitHub account used by Copilot CLI shown ([ae9906a](https://github.com/MrBiggleux/gitsune/commit/ae9906a0e94ba2e57ed628af4751d34c932b5e07))
* **links:** clickable email addresses in commit messages ([fda33ee](https://github.com/MrBiggleux/gitsune/commit/fda33ee2a71f55faf3af556a138b95f058b64152))
* **tabs:** current branch deleted on the server flagged in the tab ([fda33ee](https://github.com/MrBiggleux/gitsune/commit/fda33ee2a71f55faf3af556a138b95f058b64152))
* **prs:** pull requests panel for a whole organization, filtered by repository name ([fda33ee](https://github.com/MrBiggleux/gitsune/commit/fda33ee2a71f55faf3af556a138b95f058b64152))
* **publication:** publish a version yourself for the Bestiaire site ([ae9906a](https://github.com/MrBiggleux/gitsune/commit/ae9906a0e94ba2e57ed628af4751d34c932b5e07))
* **settings:** export and import settings to move to another machine ([fda33ee](https://github.com/MrBiggleux/gitsune/commit/fda33ee2a71f55faf3af556a138b95f058b64152))
* **review:** file tree and whitespace options in the pull request review ([fda33ee](https://github.com/MrBiggleux/gitsune/commit/fda33ee2a71f55faf3af556a138b95f058b64152))
* **review:** local diff of files too large for the host ([fda33ee](https://github.com/MrBiggleux/gitsune/commit/fda33ee2a71f55faf3af556a138b95f058b64152))
* **review:** “viewed” files and resizable splitter in the pull request review ([fda33ee](https://github.com/MrBiggleux/gitsune/commit/fda33ee2a71f55faf3af556a138b95f058b64152))
* **review:** review pull requests in Gitsune, with help from AI ([ae2c599](https://github.com/MrBiggleux/gitsune/commit/ae2c599524a054728742dda9d3550c303608281d))
* **review:** review of GitLab merge requests and Azure DevOps pull requests ([fda33ee](https://github.com/MrBiggleux/gitsune/commit/fda33ee2a71f55faf3af556a138b95f058b64152))
* **sources:** one shared repository or one repository per resource type, in the Hooks and Skills tabs ([fda33ee](https://github.com/MrBiggleux/gitsune/commit/fda33ee2a71f55faf3af556a138b95f058b64152))
* **stash:** changes of a stash, untracked files included, and its actions ([fda33ee](https://github.com/MrBiggleux/gitsune/commit/fda33ee2a71f55faf3af556a138b95f058b64152))
* **worktrees:** list, create, open and delete a repository's worktrees ([fda33ee](https://github.com/MrBiggleux/gitsune/commit/fda33ee2a71f55faf3af556a138b95f058b64152))


### 🐛 Fixes

* **submodule:** reattach a submodule whose folder lost its .git link ([fda33ee](https://github.com/MrBiggleux/gitsune/commit/fda33ee2a71f55faf3af556a138b95f058b64152))
* **diff:** without line wrapping, horizontal scrolling of the diff and of the review (side by side included) without clipped or overlapping lines ([fda33ee](https://github.com/MrBiggleux/gitsune/commit/fda33ee2a71f55faf3af556a138b95f058b64152))
* **diff:** with “Ignore whitespace”, Stage hunk, Discard and line selection available again: only the changes shown are taken ([fda33ee](https://github.com/MrBiggleux/gitsune/commit/fda33ee2a71f55faf3af556a138b95f058b64152))
* **fetch:** automatic fetch no longer stuck behind a silent server or a waiting SSH agent (90 s network timeout, other tabs keep going); with several remotes, the others are fetched even when one fails, with a clear message for an unknown SSH host key ([fda33ee](https://github.com/MrBiggleux/gitsune/commit/fda33ee2a71f55faf3af556a138b95f058b64152))
* **tabs:** with tabs on the side, notifications panel opened beside its bell and groups shown as color dots when collapsed ([9ccb2c9](https://github.com/MrBiggleux/gitsune/commit/9ccb2c9d3ea06db0753b7c2001b5df9e189c7f95))
* **engine:** discarding files where only line endings or the encoding changed ([9ccb2c9](https://github.com/MrBiggleux/gitsune/commit/9ccb2c9d3ea06db0753b7c2001b5df9e189c7f95))
* **signing:** SSH signing with 1Password installed from the Microsoft Store ([9ccb2c9](https://github.com/MrBiggleux/gitsune/commit/9ccb2c9d3ea06db0753b7c2001b5df9e189c7f95))
* **app:** pre-releases recognized by release notes and updates ([fda33ee](https://github.com/MrBiggleux/gitsune/commit/fda33ee2a71f55faf3af556a138b95f058b64152))
* **accounts:** each remote signs in with its own account ([fda33ee](https://github.com/MrBiggleux/gitsune/commit/fda33ee2a71f55faf3af556a138b95f058b64152))
* **accounts:** issues and pull requests with the main remote's account ([fda33ee](https://github.com/MrBiggleux/gitsune/commit/fda33ee2a71f55faf3af556a138b95f058b64152))
* **repositories:** repositories Git already trusts are accepted ([ae2c599](https://github.com/MrBiggleux/gitsune/commit/ae2c599524a054728742dda9d3550c303608281d))
* **history:** a repository with a reference to a missing object still opens ([fda33ee](https://github.com/MrBiggleux/gitsune/commit/fda33ee2a71f55faf3af556a138b95f058b64152))
* **AI:** Copilot CLI 1.x account recognized after signing in ([ae9906a](https://github.com/MrBiggleux/gitsune/commit/ae9906a0e94ba2e57ed628af4751d34c932b5e07))
* **AI:** Copilot CLI sign-in with a code rather than the browser ([fda33ee](https://github.com/MrBiggleux/gitsune/commit/fda33ee2a71f55faf3af556a138b95f058b64152))
* **engine:** a pull or branch switch that would overwrite local changes is refused ([fda33ee](https://github.com/MrBiggleux/gitsune/commit/fda33ee2a71f55faf3af556a138b95f058b64152))
* **security:** tokens limited to HTTPS and the account's host, writes without symbolic links, checked import ([ae2c599](https://github.com/MrBiggleux/gitsune/commit/ae2c599524a054728742dda9d3550c303608281d))
* **security:** launched programs, redirects, release chain and automatic sources ([#56](https://github.com/MrBiggleux/gitsune/issues/56)) ([7a63af1](https://github.com/MrBiggleux/gitsune/commit/7a63af121096d0ac68c19a0053468d88fcd2b97f))


### ⚡ Performance

* **surveillance:** only what changed is reloaded, spaced reloads and diff reloaded ([ae2c599](https://github.com/MrBiggleux/gitsune/commit/ae2c599524a054728742dda9d3550c303608281d))
* **interface:** narrow selectors, graph in memo and separate message area ([ae2c599](https://github.com/MrBiggleux/gitsune/commit/ae2c599524a054728742dda9d3550c303608281d))
* **interface:** long lists rendered in chunks, rows in memo ([fda33ee](https://github.com/MrBiggleux/gitsune/commit/fda33ee2a71f55faf3af556a138b95f058b64152))
* **projects:** dragging a card without redrawing or remeasuring the others ([ae2c599](https://github.com/MrBiggleux/gitsune/commit/ae2c599524a054728742dda9d3550c303608281d))
* **engine:** tags read at once, commit detail cached and dropped when outdated ([ae2c599](https://github.com/MrBiggleux/gitsune/commit/ae2c599524a054728742dda9d3550c303608281d))
* .gitignore preview, discarding files, sources, home, merged branches and avatars ([fda33ee](https://github.com/MrBiggleux/gitsune/commit/fda33ee2a71f55faf3af556a138b95f058b64152))
* **hosts:** bounded per-PR requests, light mode, parallel GitHub review, Bitbucket without duplicates ([ae2c599](https://github.com/MrBiggleux/gitsune/commit/ae2c599524a054728742dda9d3550c303608281d))
* **interface:** long lists virtualized, deferred filters and reloads without needless renders ([ae2c599](https://github.com/MrBiggleux/gitsune/commit/ae2c599524a054728742dda9d3550c303608281d))
* **engine:** bounded history walks, summaries in parallel and commands off the main thread ([ae2c599](https://github.com/MrBiggleux/gitsune/commit/ae2c599524a054728742dda9d3550c303608281d))


### 📦 Build and dependencies

* Bump base64 ([#19](https://github.com/MrBiggleux/gitsune/issues/19)) ([78b0be2](https://github.com/MrBiggleux/gitsune/commit/78b0be2e1f02babc97564d904e9a3eba19a95fdd))

## [0.4.0](https://github.com/MrBiggleux/gitsune/compare/v0.3.0...v0.4.0) (2026-10-26)


### ✨ New features

* **agents:** Agents view — tasks of Copilot's cloud agent and Claude Code sessions ([889502f](https://github.com/MrBiggleux/gitsune/commit/889502f36160317fa40db034aa5c2317516dfe2c))
* **app:** open repositories by dragging folders onto the window ([889502f](https://github.com/MrBiggleux/gitsune/commit/889502f36160317fa40db034aa5c2317516dfe2c))
* **assist:** skills editor, spell checker and AI features switch ([889502f](https://github.com/MrBiggleux/gitsune/commit/889502f36160317fa40db034aa5c2317516dfe2c))
* **assist:** commit messages written by Claude ([889502f](https://github.com/MrBiggleux/gitsune/commit/889502f36160317fa40db034aa5c2317516dfe2c))
* **assist:** review, explanations, conflicts and the OpenAI, Gemini and Copilot providers ([889502f](https://github.com/MrBiggleux/gitsune/commit/889502f36160317fa40db034aa5c2317516dfe2c))
* **branches:** delete the remote branch or tag on the server ([889502f](https://github.com/MrBiggleux/gitsune/commit/889502f36160317fa40db034aa5c2317516dfe2c))
* **conflicts:** external merge tools and AI explanation of a branch ([889502f](https://github.com/MrBiggleux/gitsune/commit/889502f36160317fa40db034aa5c2317516dfe2c))
* **hooks:** library of hook templates (sorting C# usings and .NET projects, ticket reference, Conventional Commits, secrets…) ([889502f](https://github.com/MrBiggleux/gitsune/commit/889502f36160317fa40db034aa5c2317516dfe2c))
* **hooks:** hook scripts written with AI ([889502f](https://github.com/MrBiggleux/gitsune/commit/889502f36160317fa40db034aa5c2317516dfe2c))
* **AI:** AI features turned off by default ([889502f](https://github.com/MrBiggleux/gitsune/commit/889502f36160317fa40db034aa5c2317516dfe2c))
* **AI:** “Local model” provider (LM Studio, Ollama, Jan, llama.cpp) ([889502f](https://github.com/MrBiggleux/gitsune/commit/889502f36160317fa40db034aa5c2317516dfe2c))
* **issues:** create a GitHub project from Gitsune ([889502f](https://github.com/MrBiggleux/gitsune/commit/889502f36160317fa40db034aa5c2317516dfe2c))
* **menus:** Labels submenu and tab menu on the home screen ([889502f](https://github.com/MrBiggleux/gitsune/commit/889502f36160317fa40db034aa5c2317516dfe2c))
* repository registry and Gitsune MCP server ([889502f](https://github.com/MrBiggleux/gitsune/commit/889502f36160317fa40db034aa5c2317516dfe2c))
* **ssh:** delete an SSH key from Settings › SSH keys ([889502f](https://github.com/MrBiggleux/gitsune/commit/889502f36160317fa40db034aa5c2317516dfe2c))
* **sync:** “Fetch with pull and push” option ([889502f](https://github.com/MrBiggleux/gitsune/commit/889502f36160317fa40db034aa5c2317516dfe2c))
* **themes:** support for forced colors (Windows contrast themes) ([889502f](https://github.com/MrBiggleux/gitsune/commit/889502f36160317fa40db034aa5c2317516dfe2c))
* **themes:** high-contrast themes (dark and light) ([889502f](https://github.com/MrBiggleux/gitsune/commit/889502f36160317fa40db034aa5c2317516dfe2c))
* **ui:** colored pull and push counters, numbers centered in the badges ([889502f](https://github.com/MrBiggleux/gitsune/commit/889502f36160317fa40db034aa5c2317516dfe2c))


### 🐛 Fixes

* **home:** name given to a repository's tab used in every view ([889502f](https://github.com/MrBiggleux/gitsune/commit/889502f36160317fa40db034aa5c2317516dfe2c))
* **details:** details panel splitter stable and less constrained ([889502f](https://github.com/MrBiggleux/gitsune/commit/889502f36160317fa40db034aa5c2317516dfe2c))
* **tabs:** an opened or cloned repository no longer joins the active tab's group ([889502f](https://github.com/MrBiggleux/gitsune/commit/889502f36160317fa40db034aa5c2317516dfe2c))
* **ui:** actions without a return value now succeed with the demo engine ([889502f](https://github.com/MrBiggleux/gitsune/commit/889502f36160317fa40db034aa5c2317516dfe2c))

## [0.3.0](https://github.com/MrBiggleux/gitsune/compare/v0.2.0...v0.3.0) (2026-10-24)


### ✨ New features

* richer tab menu, open on the host, macOS signing; SSH, window and administrator terminal fixes (#25) ([#25](https://github.com/MrBiggleux/gitsune/issues/25)) ([81bdbe5](https://github.com/MrBiggleux/gitsune/commit/81bdbe5db04e48280696dea2c81b3f4efb1fd011))
* common, per-workspace and per-repository rules (0.3.0) (#21) ([#21](https://github.com/MrBiggleux/gitsune/issues/21)) ([2a76fd3](https://github.com/MrBiggleux/gitsune/commit/2a76fd3f1936f14f4f34bf4719407ea271ba9cbe))

## 0.2.0 (2026-10-23)


### ✨ New features

* **engine:** embedded Git engine (libgit2), nothing else to install on Windows, macOS and Linux
* **tabs:** tabs and tab groups (name, color, collapse), renaming and reordering with the pointer or the keyboard
* **home:** recent and pinned repositories, statistics, activity map and workspaces
* **palette:** command palette and quick open of known repositories
* **graph:** commit graph colored by branch and virtualized, with search, avatars and per-branch scope
* **graph:** Issues column and clickable ticket references in the history
* **diff:** unified or side-by-side diff, syntax highlighting, invisible characters, file tree and before/after for media
* **commit:** stage by file or by hunk, amend, commit then push, and target branch shown in the commit area
* **commit:** Conventional Commits, spell checker, message template and commit signing (OpenPGP, SSH, X.509)
* **branches:** branches, tags and stashes; merge, rebase, cherry-pick, revert and reset from the menus
* **branches:** editable tracked branch, warning when it is deleted, and detection of squash or rebase merges
* **conflicts:** conflict-by-conflict resolution assistant (ours, theirs, both, base)
* **accounts:** GitHub, Azure DevOps, GitLab and Bitbucket accounts, tokens in the system keychain, and SSH keys
* **pr:** pull requests with reviews, checks (CI) and PR stacks
* **issues:** GitHub, GitLab, Azure Boards and Bitbucket issues and boards
* **repository:** repository settings: protected and hidden branches, pull strategy, automatic fetch and messages
* **git-flow:** Git Flow, compatible with git flow
* **lfs:** Git LFS, .gitignore and .gitattributes editors
* **hooks:** hooks for Gitsune's operations, enabled one by one, and global hooks
* **sources:** shared sources of hooks, skills and instructions for the whole team
* **AI:** “AI assistants” page: instructions, skills and prompts for Claude, Copilot, Codex, Cursor…
* **clone:** hosts' “Open with…” links and URL from the clipboard
* **terminal:** terminal in the repository, as administrator on Windows
* **notifications:** notification center and error log files
* **help:** built-in help and release notes shown after an update
* **interface:** light and dark themes, resizable panels, interface in French, English and Serbian

### 🐛 Fixes

* **network:** direct HTTPS authentication (WinHTTP) and a new attempt after an interrupted transfer

### ⚡ Performance

* incremental, paginated history, status cache and views loaded on demand
