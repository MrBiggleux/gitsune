<p align="center">
  <img src="public/gitsune.svg" width="112" alt="Gitsune" />
</p>

<h1 align="center">Gitsune</h1>

<p align="center">
  A sleek, fast desktop Git client — the visual clarity of GitKraken, the efficiency of Fork.<br />
  Windows · macOS · Linux — nothing else to install.
</p>

<p align="center">
  <strong>English</strong> · <a href="README.fr.md">Français</a> · <a href="README.sr.md">Srpski</a>
</p>

---

## Features

- **Home**: recent and pinned repositories (branch, changes, ahead/behind, last commit),
  statistics (commits over 7 and 30 days, streak of consecutive days), 12-week activity map,
  most active repositories.
- **Tabs and tab groups**, Chromium-style: name, color, collapse, drag and drop;
  Ctrl+Tab, Ctrl+1…9, Ctrl+W.
- **Commit graph** colored by branch, avatars in the nodes, branch labels (local and remote
  merged), tags, stashes; virtualized (tens of thousands of commits); search by message, author
  or SHA.
- **Commit details**: message, author and committer, parents, changed files; inline or
  side-by-side **diff**.
- **Staging** file by file or **hunk by hunk**, discarding a hunk, commit (with "Amend last
  commit"), commit and push.
- **Git operations**: fetch, pull (merge or rebase), push (force with a check of the remote
  state), clone, branches (create, check out, rename, delete, track), merge (`--no-ff`), rebase,
  cherry-pick, revert, reset (soft, mixed, hard), tags, stashes, remotes, **Git Flow**
  (compatible with `git flow`) and **Git LFS**.
- **Conflicts**: banner for the operation in progress (Continue, Skip, Abort), resolution
  assistant conflict by conflict (ours, theirs, both, the base in diff3), result editable by
  hand.
- **Multiple accounts** (GitHub, GitHub Enterprise, Azure DevOps, GitLab, Bitbucket, others):
  tokens stored in the **system keyring**, account chosen per repository; when cloning, a list
  of your accounts' repositories.
- **SSH**: SSH agent, key per account, ed25519 key generation (passphrase in the keyring),
  public key added to GitHub.
- **Pull requests** (GitHub, Azure DevOps, GitLab): review status (approved, changes
  requested…), detailed checks (CI), branch checkout.
- **Issues and boards** (GitHub, GitLab, Azure Boards, Bitbucket): filtered list (state,
  labels, "assigned to me", search), details with comments, creation (with the work item type on
  Azure and Bitbucket), closing (completed or not planned), labels and assignees, branch for an
  issue; boards with drag-and-drop cards: GitHub Projects ("Status" column), GitLab boards
  (label lists) and Azure Boards team boards.
- **Jira** (optional, Settings › Links and issues): Cloud or Server / Data Center sites; title,
  status, type, priority and assignee of the issues mentioned in commits; issues assigned to you
  in "My work".
- **Repository settings** (in its `.git/config`): main branch and **protected branches**
  (padlock, confirmation before deleting or force-pushing); pull strategy (merge, rebase,
  fast-forward only), pruning and automatic fetch specific to the repository; **commit
  signing** with OpenPGP, SSH or X.509 (keys found, signing test; signed commits, amends,
  merges, cherry-picks and reverts, "Signed" badge); spell checker languages, **Conventional
  Commits** convention (types, scopes, "!", input help, optional blocking), summary length and
  message template; **hidden branches** in the graph and the sidebar (`dependabot/*`…), graph
  scope on opening.
- **Assistant** (AI features enabled): a conversation thread with **GitHub Copilot CLI** or
  **Claude Code** on your machine, in a worktree created for it; tools, plan, diffs and
  permissions in the panel, attached skills, local history per repository and resumed session.
- **AI assistants** (repository settings): instructions, skills, prompts and agents read by
  Claude, GitHub Copilot, Codex, Cursor, Gemini or Windsurf (`AGENTS.md`, `CLAUDE.md`,
  `.github/copilot-instructions.md`, `.claude/skills/`…), edited without committing, created
  from templates; "single source": `CLAUDE.md` imports `AGENTS.md`.
- **Shared sources** (Settings): a Git repository (latest `vX.Y.Z` tag or head of a branch) or
  a folder, even on a network share, that provides hooks and skills to the team; local copy
  checked at startup and then regularly, change log, automatic or suggested update, rollback to
  the previous version; its hooks can serve as global hooks, its skills are deployed to
  `~/.claude/skills`, `~/.copilot/skills` or `~/.agents/skills` (Settings › Skills › Global). In
  a repository ("AI assistants" page): skills, hooks and instructions deployed locally (excluded
  from Git) or shared (committed), managed blocks in `AGENTS.md` / `CLAUDE.md`; updates
  suggested in a banner, never applied without consent, conflicts shown with a diff.
- **Themes**: Gitsune, Darcula, One Dark, Nord, Solarized, GitHub, IntelliJ…; accent color,
  density, code font; layout suited to large screens as well as narrow windows; animations
  (can be turned off).
- **`gitsune://` links** for the other applications of the suite (Baku): open a repository, the
  history of a file, a commit, the blame of a line, a branch (with confirmation) or prefill the
  commit message (never committed automatically).
- **Command palette** (Ctrl+K): actions, branches, recent repositories, tabs.
- **Built-in help** (F1): guide by topic with search, keyboard shortcuts, release notes shown
  after each update.

## Development

Prerequisites: Node.js 22 or later, stable Rust; on Linux, Tauri's dependencies
(`libwebkit2gtk-4.1-dev librsvg2-dev libdbus-1-dev`); on Windows, the Visual Studio C++ build
tools and [Strawberry Perl](https://strawberryperl.com/) (OpenSSL, compiled with the
application for ed25519 SSH keys: the Perl of Git for Windows does not work,
`OPENSSL_SRC_PERL` can point to the right one).

The suite's shared code (GitHub and Jira connectors, HTTP client) comes from the Bestiaire
kit, submodule `vendor/bestiaire`: `git clone --recurse-submodules`, or
`git submodule update --init` after a clone. The kit's repository is public: neither the clone
nor CI needs a token.

```sh
npm install
npm run dev        # UI only, in the browser, with demo repositories
npm run app        # desktop application (real Rust engine)
npm run app:build  # installers (embedded Git for LFS downloaded when needed)
```

Checks:

```sh
npm run format:check && npm run lint && npm run typecheck && npm test
cargo fmt --all --check && cargo clippy --workspace --all-targets -- -D warnings && cargo test --workspace
```

### Publishing a release yourself (Bestiaire site)

Without building on GitHub Actions (and no minutes used): `npm run publication` builds the
installers on this machine and prepares the folder expected by the Bestiaire site
(`public/telechargements/gitsune/`); `--release` also publishes them on GitHub.

```sh
npm run publication                                  # version from package.json
npm run publication -- --version 0.5.0-beta.1        # prerelease (package.json restored)
npm run publication -- --release                     # + GitHub release, then the site republishes itself
npm run publication -- --sortie ../bestiaire/public/telechargements/gitsune
npm run publication -- --notes-seules
```

- **Output**: `publication/<version>/notes.md` and the installers (`*-setup.exe`, `*.msi`,
  `*.dmg`, `*.AppImage`, `*.deb`, `*.rpm`), plus `publication/historique.json`, the notes of
  every published version in the site's format (completed at each publication, versions from
  `CHANGELOG.md` included).
- **Notes**: the version's section in `CHANGELOG.md` if it exists, otherwise the commits
  (Conventional Commits) since the previous tag, grouped like the changelog of the other
  applications (✨ New features, 🐛 Fixes…).
- **Version**: `--version` is written into `package.json` and `Cargo.toml` for the duration of
  the build (version shown by the UI and seen by the built-in updater), then these files are
  restored, even after an error or a Ctrl+C.
- **Update signatures**: with `TAURI_SIGNING_PRIVATE_KEY` (the key's content) or
  `TAURI_SIGNING_PRIVATE_KEY_PATH` (its path), and `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`, each
  installer gets its `.sig`, published next to it (site folder and release). A release
  published this way has no `latest.json`: it is not offered as an automatic update.
- **Systems**: each machine only produces its own installers; build on each system, then merge
  the folders (an existing folder is completed). A non-numeric prerelease (`-beta.1`) has no
  MSI installer: WiX rejects it, only the NSIS installer is produced.
- **`--release`** (GitHub CLI `gh` signed in, commit already pushed): release created with the
  installers and the notes (prerelease if the version is one), or installers added to an
  existing release; the Bestiaire site is notified and republishes itself (`--sans-site` to
  skip this). The release workflow builds the Windows, macOS (Apple Silicon) and Linux (x64, ARM64) installers of each new release; a manual run (Actions › Release › Run workflow: platforms ticked, tag of the release to complete) rebuilds the ones that failed. It does not rebuild a release that already has its installers; the repository variable `PUBLICATION_LOCALE` set to `true` (Settings → Secrets and variables → Actions → Variables) disables every automatic build, manual runs remaining possible.
- `--sans-compilation` reuses the installers already built; application-specific settings in
  the `publication` section of `package.json`; `npm run publication -- -h` for all the
  details. Script shared by the applications of the suite (taken from Datanuki).

## Architecture

See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md). In short: a React UI (zustand, virtualized
lists, motion) talks to a Rust engine through Tauri commands; the engine embeds libgit2 (no Git
installation required) and stores secrets in the system keyring.

## License

[GNU GPL v3.0](LICENSE) (`GPL-3.0-only`), © 2026 MrBiggleux. Gitsune may be used, studied,
modified and redistributed; a modified version that is distributed must be distributed under the
same license, with its source code. Versions up to 0.9.0 were released under the MIT license.
