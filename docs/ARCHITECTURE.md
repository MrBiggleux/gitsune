# Gitsune architecture

```
┌─────────────────────────────── UI (src/) ──────────────────────────────┐
│ App ─ TabStrip (tabs, groups)                                          │
│     ├ Home (recent, stats, activity)                                   │
│     ├ RepoView ─ Toolbar · Sidebar · CommitGraph / DiffView /          │
│     │            ConflictView / PullRequests · DetailsPanel            │
│     └ Dialogs (clone, accounts, settings, flow, LFS…) · CommandPalette │
│ store/ (zustand): tabs, recent, repos, accounts, settings, ui, toasts  │
│ lib/actions.ts: Git operations + notifications + reload                │
│ lib/backend: `Backend` contract ─┬─ tauri.ts (Rust engine)             │
│                                  └─ demo.ts  (simulated repositories)  │
└──────────────────────────────────┬─────────────────────────────────────┘
                     invoke / events (gitsune://progress, repo-changed)
┌──────────────────────────────────┴─────────────────────────────────────┐
│ src-tauri: commands, folder watching, accounts (JSON) and               │
│ secrets (system keyring), hosting services (GitHub, Azure, GitLab)      │
│ crates/gitsune-core: Git through libgit2 (git2, embedded) — log, diff,  │
│ index, branches, merge, rebase, conflicts, stash, remotes, Flow, LFS    │
└─────────────────────────────────────────────────────────────────────────┘
```

## UI

- **One module per responsibility**: the zustand stores hold the state (persisted tabs,
  repositories loaded in memory), the components display it. Operations that change a repository
  go through `lib/actions.ts`, which shows the result and reloads the repository. Only one at a
  time per repository (`store/operations.ts`, `exclusive`): another one requested meanwhile is
  refused with a message, the automatic fetch (background task) is waited for and then gives way;
  during the operation, reloads from the watcher are ignored (half-written files) and the
  toolbar shows the button as busy.
- **Graph** (`lib/graph.ts`, tested): lane layout computed on the UI side from the commits'
  parents (topological order provided by the engine). Lanes do not drift: lines stay straight
  and a freed lane is reused. Rendering (`GraphCell`) draws each row as SVG; the list is
  virtualized (`@tanstack/react-virtual`) and loaded in pages.
- **Conflicts** (`lib/conflict.ts`, tested): splitting of the markers (diff3 included) and
  rebuilding of the file from the choices made; the engine also provides the base / ours /
  theirs versions from the index.
- **Responsive layout**: three columns on a large screen; below 1080 px, branches move to an
  overlay panel; below 820 px, details too. Toolbar and graph adapt through CSS container
  queries.
- **Repository registry** (`gitsune-core::registry`, `store/registry.ts`):
  `<config>/repositories.json` keeps recent repositories, tab names, labels and workspaces
  (atomic write, delayed by one second; readable by other programs). The stores stay in
  memory and in the window's storage (immediate display); at launch, the most recent copy wins
  (`updatedAt`). Each repository has an identifier, copied with its name and labels into
  `.git/gitsune/repo.json`: a moved repository is recognized when it is opened or when a
  workspace is scanned, and a lost registry rebuilds itself.
- **Settings transfer** (Settings › Transfer; `lib/settingsTransfer.ts`: format and pure
  functions, `lib/settingsTransferIO.ts`: collection and application;
  `gitsune-core::transfer`): a versioned JSON file (`format: "gitsune-settings"`) in
  five parts to choose from — preferences (`settings` store, layout), accounts (without secrets)
  and per-repository accounts, workspace (registry, tabs and groups, graph scope, remotes and
  branch of each known repository), repository settings (`.git/config` level, common and
  workspace rules), global hooks (scripts) and shared sources. Repositories are read in one
  call (`repo_snapshots`, in parallel, without walking the history). On import, paths are
  rewritten from folder mappings (longest prefix; home folder and workspaces suggested, system
  separators), programs from another system left aside, accounts recognized by host and
  identifier, recent repositories, labels and workspaces merged; missing repositories are
  cloned again (`cloneMissing`) and get their settings and tabs back.
- **MCP server** (`gitsune --mcp`, `gitsune-core::mcp`, intercepted in `main` before the single
  instance): JSON-RPC 2.0 over stdio, without dependencies; read-only tools
  (`list_repositories`, `list_labels`, `repository_status`, `list_branches`, `recent_commits`)
  on known repositories only (registry and workspaces, scanned at most every 30 s). Off by
  default: `<config>/mcp.json`, written by the UI (`store/mcp.ts`: `mcpServer` setting and AI
  features turned on), read at launch; refused otherwise.
  **Write tools** (`create_branch`, `checkout`, `commit`, `stash`, `fetch`, `pull`,
  `push`, `open_repository`), behind a second setting (`mcpWriteTools`, `writeTools` in
  `mcp.json`, off by default): the server checks the arguments and resolves the repository, then
  hands the request to the open application through the `gitsune-core::mcp_bridge` bridge —
  listening on 127.0.0.1 (`src-tauri/src/mcp_bridge.rs`), rendezvous file
  `<config>/mcp-bridge.json` (port, 256-bit key, process; 0600 on Unix) published only when the
  write tools are turned on and removed on exit; one JSON request and response per connection,
  key compared in constant time. The UI receives `gitsune://mcp-request`, has it confirmed
  (`McpRequestDialog`, queue `store/mcpRequests.ts`, serialized runs; `open_repository` without
  confirmation), runs it through `actions.ts` (`lib/mcpRequests.ts`: repository opened in a tab,
  result checked against the state read again) and answers through `mcp_reply` with the
  repository's notifications during the operation. Without an answer within 14 minutes, the
  request is refused.
- **Cloud agents** ("Agents" view, `AgentsView.tsx`, loaded on demand): tasks of Copilot's cloud
  agent through GitHub's "agent tasks" REST API (`providers/github_agents.rs`, preview
  `2026-03-10`; 401/403/404 refusals translated into `AgentTasksDenied`), read again every
  30 s while a task is progressing; Claude Code sessions found in recent commits
  (`gitsune-core::agent_sessions`, `Claude-Session:` line, walk bounded to 3,000 commits);
  a Claude session started by `claude --cloud` in a terminal (`claude_cli.rs`), the task passed
  through a temporary file, never interpreted by the shell.
- **Security** ("Security" view, `SecurityView.tsx`, loaded on demand; `store/security.ts`,
  `lib/security.ts`): GitHub Advanced Security alerts, read-only, through
  `bestiaire_connectors::github` (`providers/github_security.rs`: code scanning of a ref,
  `refs/heads/<branch>`, `refs/pull/<n>/merge` or the default branch, and details of an alert
  with the rule's help; Dependabot; secret scanning, never the value of a secret), pages of 100
  capped at 2,000 alerts, nothing read before the view is opened, lists kept 5 minutes per
  ref. SARIF files read by `bestiaire-analysis` (`src-tauri/src/sarif.rs`: `.sarif` or
  `.json`, 100 MB at most, only the flattened report is returned); absolute paths of a SARIF
  produced in CI brought back to the repository (`repoRelative`). A common model (`Problem`)
  serves both sources: list virtualized by severity, rule or file, details with the data
  path and opening of the file at the line (blame). `security_events` scope added to the
  GitHub token. Comparison with the default branch, by alert number (`compareAlerts`):
  introduced (open on the branch, not on the default branch) and fixed (state `fixed` on the
  branch, still open on the default branch), two more lists kept in cache. Dependency review
  from the PR's target (otherwise the main branch) to the branch. SARIF from a GitHub Actions
  artifact: recent artifacts of the repository filtered by branch (one list, 300 at most),
  archive read under 200 MB (`tooLarge` from the kit → `downloadTooLarge`), `.sarif` /
  `.sarif.json` files extracted by a minimal zip reader (`sarif.rs`, `flate2`) and merged into
  one report. Markers in diffs (`useSecurityMarks`, `SecurityMark`): only the alerts and the
  report already in memory, no request; a click selects the problem in the store (`focus`) and
  opens the view.
- **README** (`crates/gitsune-core/src/readme.rs`, `components/repo/ReadmeView.tsx` loaded on
  demand, `lib/markdown.ts` in `document` mode, `lib/readmeCommands.ts`,
  `lib/readmeLinks.ts`): README found in GitHub's order (`.github`, root, `docs`), cut at
  1 MB; linked Markdown files and images of the repository read through a checked path
  (`safe_path`), images as `data:` (5 MB at most); web images over `https:` only, without
  referrer. The usual HTML of READMEs is brought back to Markdown (nothing injected). Command
  blocks: shell from the language, session prompts and outputs removed, values to fill in
  flagged; run through `run_readme_command`: native dialog with the exact text each time, then
  `terminal::run_in` at the repository root. Shown when a repository is opened in a new tab
  (`openRepoPath`, setting `readmeOnOpen`; not for restored tabs nor when another view is
  requested), from the palette or a tab's menu.
- **Host status** (`providers/host_status.rs`, `store/hostStatus.ts`,
  `components/repo/HostStatus.tsx`): public status pages (GitHub, Bitbucket, Azure DevOps,
  GitLab.com) read by `bestiaire_connectors::status`, without an account or token, at most
  once every 5 minutes per host, shared by the tabs, only when a repository of that host is
  displayed and the window visible. Badge on the host's button, details (incidents, affected
  services) under its arrow; a network failure (fetch, pull, push) mentions the incident from
  the last state read, without any extra request.
- **Terminals and commands** (`terminal.rs`, `scripts.rs`, `programs.rs`; UI:
  `lib/run.ts`, `store/run.ts`, `components/repo/runMenus.tsx`): profiles detected once
  (PATH, Git for Windows, `vswhere` for Visual Studio's Developer PowerShell / command prompts,
  iTerm, Linux terminals) and opened in the repository; `package.json` scripts and script
  files (`.ps1`, `.cmd`/`.bat`, `.sh`, `.mjs`/`.cjs`/`.js`, `.py`) read by the engine, at the
  root or also in subfolders (repository option: `ignore` walk bounded in depth and entries,
  without `node_modules`, hidden folders or nested repositories); the UI only gives a folder
  and a name, or a path, which are checked (inside the repository, without `..` or an outgoing
  link). Scripts run with the project's package manager, files with their interpreter, in
  their folder; allowed once per repository, folder, name and command, or per path and SHA-256
  hash of the file (native confirmation showing its beginning, again if they change);
  custom commands kept in `<config>/programs.json`, each new or changed script confirmed
  natively. A script runs in a visible terminal that stays open: `-NoExit -Command`
  (PowerShell, never an encoded script nor a bypassed execution policy), temporary `.cmd` or
  `sh` file (0700) that deletes itself.
- **Themes**: CSS variables per palette (`data-palette`) and family (`data-kind`) on `<html>`.
  High-contrast themes (`high-contrast-*`, text at 7:1 at least, checked by
  `lib/themes.test.ts`): fixed accent, focus drawn everywhere, used automatically when the
  system asks for high contrast (`prefers-contrast: more`, setting `systemContrast`). Forced
  colors (Windows contrast themes, `forced-colors: active`): `data-forced` on `<html>`,
  `forced-color-adjust: none` and surfaces, text, selection in system colors (`Canvas`,
  `CanvasText`, `Highlight`, `Mark`…), the rest coming from the family's high-contrast theme.
- **Light display** (`lib/renderMode.ts`, setting `liteMode`: automatic, on, off): without a
  graphics card, WebView2 draws everything on the processor (and, over Remote Desktop, every
  frame crosses the network). In automatic mode, it turns on when the WebGL renderer is
  software (SwiftShader, "Microsoft Basic Render Driver", llvmpipe, or no WebGL) or when the
  Windows session is remote (`display_info` command,
  `GetSystemMetrics(SM_REMOTESESSION)`, read again when focus comes back). It sets `data-lite`
  on `<html>` (no `backdrop-filter`, shadows reduced to a thin line through `--shadow` in
  `themes.css`), stops CSS animations (`data-motion="off"`, except activity indicators) and
  motion's (`MotionConfig reducedMotion="always"`). The blur behind a dialog is the most
  expensive: without it, fast typing in the palette goes from 236 to 37 ms (p95, processor
  slowed down 4×, without GPU).
- **Input fields**: the state of a field that filters a large view (graph search, branch
  filter) lives in a small component; the view receives the value through `startTransition`
  (interruptible rendering), never on every keystroke as an urgent render.
- **Reloads** (`store/repos.ts`): after a file change, the history is read again only if the
  refs, HEAD, the stashes or the graph scope have changed; identical data keeps the same
  object, so that components do not re-render. Long lists (graph, changed files) are
  virtualized; those that scroll with other content (sidebar branches and tags, workspaces,
  quick search, issues, PRs) are mounted in slices of 150 rows as the bottom gets near
  (`hooks/useChunks.ts`), rows in `memo`, animations limited to the first 30. A repository's
  refreshes run in series: a burst of watcher events only starts one more after the current
  one, with the needs merged. The watcher says what changed (`RepoChange`, `lib/repoChange.ts`):
  file or index → the status only; remote branches, tags, stashes → the refs only; HEAD, local
  branch, operation in progress → everything. A change already covered by a reload started
  after it (the one that follows an operation of the application) is ignored, and those from
  the watcher alone are spaced by at least the duration of the previous one (400 ms to 10 s).
  The reported files make the displayed diff be read again (`store/fileChanges.ts`), even if
  the status does not change.
  On opening, the tab only waits for the light read of the repository (`openRepo` without
  accounts); the graph shows before the working copy status, from which the numbers of
  changed files are derived.
- **Infinite scrolling** (`CommitGraph.tsx`, `lib/graph.ts`): short first page (300
  commits), then pages of 1,500 as the bottom gets near; the graph layout resumes where it
  stopped when the history has only grown longer.
- **Line counts**: off by default (setting "Changed line counts"); the engine then computes
  them neither for a commit's details nor for the status.

- **Built-in help** (`src/help/`, `components/help/`, loaded on demand): topics as data per
  language (text with `code`, **bold**, links `[…](#topic)` and shortcuts
  `{key:name}` taken from `lib/shortcuts.ts`), accent-insensitive search. Opened by F1 (⌘⇧? on
  macOS), the "?" button of the tab bar, the palette and Settings › About.
- **Release notes**: `CHANGELOG.md` (release-please, in English) read at build time (`?raw`)
  and split by `lib/releaseNotes.ts`; translated in `src/help/changelog/fr.md` and `sr.md` (same
  versions, sections and items, `TRANSLATED_RELEASES`; a version not translated yet shows in
  English with a note). At startup (`store/onboarding.ts`, key `gitsune.onboarding`), if
  the installed version is newer than `seenVersion` and `releaseNotes` is true, the help opens
  on the notes in "what's new" mode (`useHelp().whatsNew`). `seenVersion` is only recorded on
  closing: "Close" (or Esc) will show them again at the next update, "Close and don't show
  again" also sets `releaseNotes` to false (can be turned back on in Settings › About). New
  installation: nothing, the version is only recorded; installation from before the notes
  (other `gitsune.*` keys): handled as an update. Automated browser (`navigator.webdriver`):
  nothing, except with `?notes` in the address.

## Engine

- **Embedded libgit2** (`git2` with `vendored-libgit2`): no Git installation is needed to read
  and change repositories, nor to clone, fetch and push (HTTPS and SSH).
- **Credentials**: for a network operation, the account chosen for the repository (otherwise
  the host's first account) provides the HTTPS token; over SSH: agent, account key (passphrase
  in the keyring), then the usual keys of `~/.ssh`. Secrets never leave the engine. One account
  per remote (`remoteAccounts`) and per submodule (`submoduleAccounts`, `store/accounts.ts`),
  carried over to their URLs by `AppCredentials::with_remotes`; without a choice, a submodule
  follows the repository's remote that shares its host and owner (`submoduleAccountOf`), not
  the account of `origin`, which could be the one of another organization.
- **External Git for transfers** (`external.rs`, setting "Git engine": `GitEngine` in
  `CloneOptions`, `FetchOptions`, `PullOptions`): clone and fetch (hence the fetch part of
  pull) by the system's `git` or the embedded distribution, which resolves deltas on all cores
  and checks out files in parallel where libgit2 has a single thread (measured on git/git
  served locally: 40 s against 33 s, a gap that grows with the number of cores and on
  Windows). Everything else stays with libgit2 on the same repository. Credentials: Gitsune
  launches itself as the prompt program (`GIT_ASKPASS`, `SSH_ASKPASS`: Git and SSH run
  `gitsune <question>` without any other argument, recognized through `GITSUNE_ASKPASS` by
  `askpass_prompt`) and answers over an ephemeral local link (127.0.0.1, single-use key in
  `GITSUNE_ASKPASS`): the account's username and token for the requested address, a key's
  passphrase; the account's SSH key through `GIT_SSH_COMMAND`; Git credential helpers set aside
  when Gitsune knows an account. No secret in the environment, the arguments or a file.
  Progress read from `--progress` (same phases), errors translated (`authFailed`, `network`,
  `notFound`, `destinationExists`, otherwise `commandFailed` with the last lines). Without Git
  available, the embedded engine is used (log).
- **Git LFS** is not handled by libgit2: the installers embed a portable Git distribution
  (`npm run git:bundle`, dugite-native, with git-lfs) used only for LFS; failing that, the Git
  installed on the system. Since libgit2 does not run external filters, a file covered by
  `filter=lfs` is staged through `git lfs clean` (`lfs::stage_lfs`): the index receives the
  pointer, with the real file's information so that it does not appear modified.
- **Clone links**: `x-github-client:`, `github-windows:`, `github-mac:`, `git-client:`,
  `x-git:`, `git:` and `gitsune:` protocols registered for the application
  (`tauri-plugin-deep-link`, single instance); `src-tauri/src/links.rs` keeps the received
  links until the UI takes them, `src/lib/cloneLinks.ts` parses them (and the clipboard text
  when the clone dialog opens), accepting only https, http, ssh, git and the
  `user@host:path` form.
- **`gitsune://` deep links** (for the other applications of the suite, Baku first):
  `open?repo=`, `history?repo=&path=`, `commit?repo=&sha=`, `blame?repo=&path=&line=`,
  `branch?repo=&name=&create=1` and `commit-message?repo=&message=` (encoded parameters,
  absolute path of the repository). Same path as clone links (single instance, `links.rs`,
  16 KiB at most for `gitsune:`); `src/lib/gitsuneLinks.ts` parses them and validates each
  parameter (absolute repository without `..`, file relative to the repository, hexadecimal
  SHA, line, branch name per `check-ref-format`, message without control characters, bounded
  sizes; tested), `src/lib/gitsuneLinkActions.ts` runs them: the repository must open (tab),
  a repository Gitsune does not know yet (no tab, not in the recent list nor in a workspace) is
  only opened after confirmation and an unknown network folder (`\\server\share`) is refused (a
  link can come from any web page, and opening a repository runs its hooks),
  checking out a branch is confirmed, creating it goes through the prefilled creation dialog,
  and the message is only prefilled in the commit area (`store/commitPrefill.ts`, replacing a
  draft is confirmed), never committed. The `gitsune:` protocol stays registered even when the
  clone links setting is off: Baku detects Gitsune through it. Without a repository:
  `workspace?path=` (shows and expands a workspace on the home page) and `command?id=`
  (closed list: `open-folder`, `clone`, `init`, `my-work`, which only open a dialog or a
  view), used by the Jump List.
- **Jump List** (Windows, setting "Taskbar Jump List", on by default):
  `src/lib/jumpList.ts` builds the list (pinned and recent repositories, workspaces, tasks;
  tested) and keeps it up to date (subscription to the stores, delayed write and only if it
  changes); `src-tauri/src/jumplist/` checks the links, shares the slots (Windows setting, 10
  by default) in turn between the categories (tested) and writes it through COM
  (`ICustomDestinationList`, `shell.rs`, crate `windows`). Each entry launches
  `gitsune.exe "gitsune://…"`: same path as deep links. The entries the user removes are kept
  in `jump-list.json` (Windows would refuse the category that contains them); turning the
  setting off empties the list and this file. The process takes the application identifier of
  the installers' shortcuts (`IDENTIFIER`, set by NSIS and MSI) before opening its window, so
  that the list follows the icon however it was launched.
- **Dock menu** (macOS, same setting, "Dock menu"): same entries as the Jump List, 15 slots
  (`src-tauri/src/jumplist/dock.rs`). A `muda` menu (Tauri's) whose entry identifiers are their
  links: Tauri relays the click to `on_menu_event`, which hands it to `links::push`. Since
  Tauri does not expose the Dock menu, `applicationDockMenu:` is added to tao's delegate class
  (`class_addMethod`, in `setup`), then the delegate is set again so that AppKit reads its
  methods again. The menu only exists while Gitsune is running.
- **GitHub sign-in** (`src-tauri/src/github_login.rs`): personal token, or sign-in with a code
  (the kit's OAuth device flow, github.com only) with Gitsune's OAuth application (public
  client identifier `CLIENT_ID`, no secret; while it is missing, the button is hidden). Same
  flow as the Microsoft sign-in: the OAuth token stays in the engine (`github_device_wait`)
  until the account is saved (`AccountInput.deviceFlow`), then goes to the keyring like a
  personal token. Requested scopes: `providers::github::SCOPES`.
- **Azure DevOps sign-in** (`src-tauri/src/accounts.rs`, `entra.rs`, `winauth.rs`): token
  (PAT), Microsoft Entra ID for dev.azure.com ("device code" flow; refresh token in the
  keyring, access tokens in memory, renewed on demand, and passed to Git as the password) or
  Windows account for an Azure DevOps Server (WinHTTP with the session's identity for the API,
  `Cred::default()` for Git, no secret). `providers::azure::execute` chooses the
  authentication and brings a server's API version down to 6.0.
- **Organization pull requests** (`src-tauri/src/providers/org.rs`): GitHub organizations
  (grouped GraphQL, `github_org.rs`; PRs of the selected repositories through the kit's
  `open_pull_requests`, unreadable repositories with a coded error), GitLab groups and Azure
  DevOps projects (one list of the group's or project's open PRs, kept one minute, serves the
  per-repository counts and the PRs themselves).
- **Updates** (`src-tauri/src/updater.rs`, `src/store/updates.ts`): GitHub releases of the
  repository (public API, without a token), most recent version beyond the installed one whose
  `latest.json` **provides a package for this system** (each system arrives at the end of its
  build), notes taken from the tag's `CHANGELOG.md` or from its translation
  (`src/help/changelog/<language>.md`, skipped versions included). Then `tauri-plugin-updater`,
  like Datanuki (fix both together), in two steps: package downloaded (progress
  `gitsune://progress`), signature checked (public key of `tauri.conf.json`) and kept in
  memory while you work; installed in place at the requested restart (Windows, macOS,
  AppImage, deb and rpm with the administrator password), refused while an operation is
  running. Only the files of the announced release are accepted; the UI only gives a version.
- **Reviewing an organization PR** (`src/lib/reviewPr.ts`,
  `gitsune_core::hosted::find_clone`): local clone found among the known repositories from
  their remotes, otherwise a clone is offered, then the review view.
- **AI helpers** (`src-tauri/src/ai.rs`, the kit's `bestiaire-ai` layer): off by default.
  `ai.rs` only keeps Gitsune's instructions (commit message, explanations of a commit and of a
  branch, review before commit, PR review, conflicts, assistant files, hooks); the `ai_*` and
  `copilot_*` commands of `commands.rs` hand over to the `bestiaire_ai::Ai` service
  (`AppState.ai`, built by `kit::ai` with Gitsune's keyring: keys under `ai:<provider>`, never
  sent to the UI). The kit does the rest: Claude (Messages API), OpenAI (Responses API) and
  Gemini (`streamGenerateContent`) over direct HTTP, streamed answer (SSE) relayed to the UI
  through the `gitsune://ai` event, cancellable requests (`ai_cancel`), retries on
  429 / 503 / 529 before the stream, cut stream reported (`network`). GitHub Copilot goes
  through the user's CLI (`bestiaire_ai::copilot`, signed in by `copilot login` or `gh`) in
  non-interactive mode, without any tool, in an empty working folder. Local model: any server
  compatible with OpenAI's "Chat Completions" API (LM Studio, Ollama, Jan, llama.cpp), at the
  address set in the UI (`aiLocalUrl`), without a key or proxy; models listed by
  `GET /models`, shorter context (`Provider::input_budget`), `<think>` reasoning removed by the
  UI (`withoutThinking`). OpenAI-compatible endpoint: same API, at the address
  `aiCompatibleUrl`, with the personal key from the keyring (`ai:compatible`) and the system
  proxy. Kit errors converted by `kit::ai_error` (subject: the brand, the address's host or
  the model). Catalog of providers and models on the UI side: `@bestiaire/ai` (`knownModels`,
  `providerInfo`, `formatPrice` in the UI language), read by `src/lib/assist.ts`.
  The context (staged diff or a commit's diff, bounded; recent summaries) comes from
  `gitsune-core::assist`; the instructions are in `ai.rs`.
  The "AI features" switch (`aiEnabled`) hides all the AI-related UI (`useAiEnabled`).
- **Assistant** (`src-tauri/src/assistant.rs`, the kit's `bestiaire-agents` layer;
  `AssistantPanel` panel, loaded on demand, at the far right of a repository's view): local
  coding agents, GitHub Copilot CLI through ACP (`copilot --acp --stdio`) and Claude Code
  through its JSON stream (`--input-format stream-json --permission-prompt-tool stdio`),
  launched and driven by the kit, which turns them into common events (`AgentEvent`: message,
  reasoning, tool, plan, permission, end of turn, coded error). One thread per conversation, in
  a worktree created for it (branch `assistant/<id>` from HEAD,
  `<parent>/<repository>.worktrees/assistant-<id>`) or in the repository. Local history per
  repository in the data folder: `assistant/<path hash>/threads.json` + `<thread>.jsonl`
  (`ThreadEntry` entries from `@bestiaire/ai`, text chunks merged before writing); the agent's
  session resumed at the next message (`--resume`, `session/load`). Events relayed through
  `gitsune://assistant` (`AssistantUpdate`: thread and entry), read by `store/assistant.ts`;
  items displayed by the kit's `threadItems`, stabilized by `lib/assistant.ts` (`memo` rows,
  virtualized list). Attached skills: their `SKILL.md`, for the agent to read (instruction
  `ai::assistant_prompt`, identical for both agents), chosen with `/` in the input
  (`slashQuery`, `matchSkills` of `lib/assistant.ts`) or with the button. No token or key: each
  CLI has its own sign-in. End of task: `assistant_work` reads the worktree (status without
  descending into untracked folders, ahead of the starting commit) at each end of turn and when
  the repository's refs move; view (worktree opened on its changes, or comparison of the
  branch), commit (prefilled message, nothing is committed in the user's place), create the
  PR (`git.createPullRequest`), abandon (worktree and branch deleted even with commits).
  Creation, deletion and end of task through `assistantActions` (`lib/actions.ts`).
  Recognizable secrets (passwords, tokens, keys, connection strings) masked by
  `bestiaire_ai::redact` before sending and in the history (`masked` on the entry, instruction
  `MASK_RULE`). Agent in the working copy (without a worktree): repository held while a turn is
  in progress (`hold` of `store/operations.ts`, "Assistant's work"); confirmed MCP requests go
  through it (`throughAgentHold`), otherwise the agent that makes them would wait for its own
  end of turn.
- **Machine policy for AI** (`GITSUNE_AI`, `kit::ai_policy`, `Policy` of `bestiaire-ai`):
  `off` turns everything off (the `Ai` service refuses, the assistant and the MCP server too,
  the write tools bridge is not published, the "AI features" switch is off and hidden),
  `local` only allows the local model (no assistant, no online service). Error `aiDisabled`
  (subject: the variable); the UI reads it through `ai_policy` (`store/aiPolicy.ts`).
- **Personal skills** (`gitsune-core::personal_skills`): `~/.claude/skills`,
  `~/.copilot/skills` and `~/.agents/skills` (folder shared by several assistants), edited in
  Settings › Skills › Global; those deployed by a shared source (sources manifest) stay
  read-only. The Specific tab leads to the deployments in repositories.
- **Window**: size, position and state (maximized, full screen) saved on close and restored at
  launch by `tauri-plugin-window-state` (`.window-state.json` in the configuration folder;
  position ignored if its screen is no longer connected). The window is created hidden
  (`visible: false`) and shown at the start of `setup`, once put back in place, so as not to
  appear first at its default size; visibility itself is not remembered.
- **In-memory caches** (`history.rs`, `repo_stats.rs`): the topological order of the history
  (kept as long as the refs do not move: a page only reads its own commits), the ahead / behind
  counts per pair of commits, and the lines counted per commit for the statistics (computed on
  several threads). A commit never changes: these results stay correct.
- **History order outside memory** (`history.rs`): when the refs have only moved forward
  (commit, fetch, new branch, stash), only the new commits are read and inserted into the known
  order; at the slightest doubt (branch moved back, commits that became unreachable, partial
  clone), full walk. The order is also written to `.git/gitsune/history-order` (atomic write,
  errors ignored): the first opening after a restart does not have to sort everything.
- **Bounded recent walks** (`history::recent_commits`): a sorted libgit2 revwalk reads the
  whole range before returning the first commit; home activity, agent sessions, recent
  subjects (AI) and the MCP server go through a heap sorted by date that stops at the limit or
  at the requested date.
- **Blame and history** (`blame.rs`): blame is computed on demand, in a view loaded on demand,
  never beyond 4 MB or 100,000 lines. A file's history walks the cached order of `history.rs`
  in pages (at most 20,000 commits examined per call, trees read once); a line's history chains
  blames limited to that line and the diff of a single file per step (30 at most). A commit's
  original PR is looked up at the host for the viewed commit only, and kept in memory.
- **Home and workspaces** (`stats.rs`, `lib/changeCounts.ts`): light summaries first (branch,
  ahead / behind, last commit: a few milliseconds per repository, displayed at once), then the
  changed files repository by repository (`change_count`, one full status each). At most 4 full
  statuses at a time in the whole engine, a single computation per repository even when
  requested twice (recent repository also in a workspace), threads that share the repositories
  (a slow repository does not hold others back), counts kept as long as the index and HEAD do
  not move.
- **Refreshed index** (`index_refresh.rs`): libgit2 never updates the file dates in the index;
  a file rewritten identically (Visual Studio, antivirus, `core.autocrlf`…) is then read and
  hashed again on every status. After a slow status (300 ms), the index is refreshed in the
  background as `git status` does, at most once per repository every 10 minutes, with Git's
  protocol: `index.lock` taken before reading (never libgit2's native refresh, which only locks
  when writing and would overwrite a `git add` made in the meantime), refreshed copy, atomic
  replacement. Index locked or managed by Git only (split index, untracked cache, fsmonitor,
  `feature.manyFiles`): nothing is done.
- **Worktrees** (`worktree.rs`): list read without file status (HEAD of each copy), read again
  only when the repository's refs change (`store/worktrees.ts`); a worktree's status is only
  computed at the moment of deleting it (changes to lose?).
- **My work** (`my_work.rs`, `providers/my_prs.rs`): on the repositories side, neither network
  nor file status (branches, ahead / behind from the `history.rs` cache, a merge base for a
  branch never pushed), several repositories at a time; on the hosting services side, one
  search per account (GitHub: two searches in one GraphQL request; GitLab, Azure DevOps: two or
  three requests), kept 5 minutes, never one request per repository or per PR.
- **Status** (`diff.rs`): the +/- lines of each file are kept per compared versions (blobs on
  the index side; index blob, size and date on the working copy side); a file changed less
  than 2 s ago is always counted again. Beyond 20,000 tracked files, the status is computed on
  several threads, by groups of top-level folders (a rename staged from one group to another
  then shows as a deletion + an addition). Untracked files are listed one by one up to 3,000;
  beyond that, their folders stay as one block (`directory`, like `git status`), as does a
  nested repository.
- **File watching** (`src-tauri/src/watch.rs`): on Linux (inotify, one watch per folder), only
  folders not ignored by .gitignore are watched, completed when folders appear or .gitignore
  changes; elsewhere, recursive watching. Everywhere, changes to ignored paths and mere reads do
  not trigger a refresh. Sliding debounce: a batch leaves after 300 ms without an event, at the
  latest after 2 s; it is classified (working copy with its files, at most 500, index,
  HEAD/local branches, other refs) and sent with the date of its last event.
- **Loading on demand** (`lib/lazyViews.ts`, `components/LazyViews.tsx`): heavy or rare views
  and dialogs (conflicts, PRs, issues, statistics, accounts, settings, help…) and syntax
  highlighting (Prism, `lib/highlight/lazy.ts`) are loaded when first needed, then preloaded
  during idle time. Bundle splitting in `vite.config.ts`: the engines (`demo.ts`, `tauri.ts`)
  and their dependencies stay out of the common file, otherwise the `await import` of
  `lib/backend/index.ts` would block startup.
- **Hosting services**: REST / GraphQL calls from Rust (reqwest) to list an account's
  repositories, the pull requests, their reviews and their checks, as well as issues and boards
  (`providers/issues.rs`: common types and dispatch by host).
  **GitHub** goes through the `github` module of the Bestiaire kit (see below): `github.rs`,
  `github_issues.rs`, `github_review.rs` are only wrappers (Gitsune account and keyring token
  → `GitHubAccount`, `HostedRepo` → `RepoRef`, kit types converted into the common contract's
  types by `kit::convert`, errors by `kit::error`). Still specific to Gitsune: authors'
  avatars (aliased GraphQL), adding an SSH key (REST), organizations and their repositories
  (`github_org.rs`, GraphQL sent by the kit's client), Copilot agent tasks
  (`github_agents.rs`, REST).
  `gitlab_issues.rs`: API v4; a GitLab board is made of label lists framed by "Open" and
  "Closed", so moving a card changes the issue's labels and state.
  `azure_issues.rs`: work items through WIQL then a grouped read of the fields, HTML texts
  converted to simple Markdown, the default team's boards (one per backlog level; the column
  sets the associated state). `bitbucket_issues.rs`: API 2.0 (BBQL filters), without boards.
  A missing token scope (`read:project`, `api`, "Work Items (Read)", `issue:write`…) gives the
  `missingScope` error, which names the scope to add; a disabled issue tracker gives
  `issuesDisabled`.
- **Pull request review** (`providers/review.rs`: common types and dispatch;
  `github_review.rs`): a PR's details read in parallel — GraphQL for the conversation, the
  reviews and the threads (`reviewThreads`), REST for the files and their patches (pages of
  100, 1,000 files at most). The review is sent in one block (`POST /pulls/{n}/reviews`:
  decision, summary, line comments with `line`/`side`, `start_line` for a range, attached to
  the `headSha` read); replies and resolution through GraphQL mutations. UI: `PrReview`
  (loaded on demand), store `prReview.ts` (pending comments kept until sent, AI review),
  `lib/prReview.ts` (patches in numbered blocks for the common highlighting, the AI's JSON
  answer). Diff of all files virtualized, threads and remarks inserted at their line. AI
  review (`ai_review_pr`): patch annotated `R12 +` / `L7 -` for well-placed remarks, JSON
  answer `{ summary, findings[] }`, lock files summarized, nothing published.
  GitLab (`gitlab_review.rs`): discussions (`DiffNote` at their line, general discussions
  without a position, approval system notes as events); the review creates drafts
  (`draft_notes`, position `base`/`start`/`head` SHA with `new_line` and/or `old_line`, hence
  `otherLine` for a context line) then publishes them in one block (`bulk_publish`) before
  `approve`; no request for changes in the API (feature hidden). Azure DevOps
  (`azure_review.rs`): one thread per comment (`threadContext` right/left), active/resolved
  status through PATCH, reviewer votes (10 approved, -5 waiting for author); the API does not
  give patches: `pr_diff::range_patches` (gitsune-core) computes them in the local repository
  between the merge base and the head, otherwise `missingCommits` (the UI suggests a fetch).
  Features missing at a host: `features` of the details, the UI hides them.
- **AI assistants** (`ai.rs`): a catalog describes where each tool looks for its files
  (instructions, skills, prompts, agents, settings; one more location = one line of
  `CATALOGUE`, and its mirror `lib/aiAssistants.ts` for the demo engine and file creation).
  The search stays bounded: known paths tested one by one, known folders listed, nested
  instructions (`docs/AGENTS.md`…) found in the index, then through a walk that respects
  .gitignore and stops at 6 levels and 10,000 entries (`truncated`). The Git state comes from
  the index and the HEAD tree already loaded (one `status` per file only if size or date
  differ): ~11 ms on 3,000 files, ~110 ms on 120,000 (mostly libgit2 loading the index).
  File access (`read_repo_file`, `write_repo_file`, `delete_repo_file`) is limited to the
  working copy: relative path without `..`, outside `.git`, neither absolute nor a Windows
  drive, and the deepest existing folder is resolved so that a symbolic link cannot lead out
  of the repository (`unsafePath`); reading limited to 1 MB (`fileTooLarge`) and to UTF-8 text
  (`notText`). These building blocks serve the future deployment of shared skills.
- **Issues mentioned by commits** (`mentions.rs`): when reading a page of history, the engine
  picks up `#12`, `owner/repo#12`, `GH-12`, `AB#123` and issue URLs in the full message
  (`CommitSummary.issues`, with `closes` after "Fixes", "Closes"…), without network. The UI
  (graph "Issues" column, commit details) takes titles and states from what the Issues view
  has already loaded (`store/issueTitles.ts`), then requests the unknown visible numbers in
  batches (`issue_titles`: one aliased GraphQL request at GitHub, `iids[]` at GitLab,
  `workitemsbatch` at Azure, a BBQL filter at Bitbucket). The demo engine carries the same
  parser (`lib/issueMentions.ts`).

## Repository settings

Stored in the repository's `.git/config` (`repo_settings.rs`, commands `repo_settings` /
`set_repo_settings`, store `store/repoSettings.ts`, sections of `RepoSettingsSections.tsx`).
Git keys when they exist, `gitsune.*` otherwise; the `gitsune.*` keys marked "(h)" can also be
set at the higher levels (see "Rule hierarchy"):

| Setting                      | Keys                                                                                                      | Used by                                                                                                                 |
| ---------------------------- | --------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| Main branch (h)              | `gitsune.mainBranch`                                                                                      | `lib/mainBranch.ts` (before Git Flow and develop, main, master, trunk): "tracked branch deleted" banner, "merged" state |
| Protected branches (h)       | `gitsune.protected` (several values)                                                                      | lock (sidebar, commit area), confirmation before deleting or force-pushing (`actions.ts`)                               |
| Pull strategy                | `pull.rebase`, `pull.ff=only`                                                                             | `git.pull` (otherwise the global setting); fast-forward only: error `notFastForward`                                    |
| Pruning                      | `fetch.prune`                                                                                             | manual and automatic fetch (otherwise the global configuration, otherwise on)                                           |
| Automatic fetch (h)          | `gitsune.autoFetch` (minutes, `off`)                                                                      | active tab (`RepoView`) and background tabs (`tabStatus.ts`)                                                            |
| Signing                      | `commit.gpgsign`, `gpg.format`, `user.signingkey`, `gpg.program` / `gpg.ssh.program` / `gpg.x509.program` | engine (`signing.rs`)                                                                                                   |
| Spell checker languages (h)  | `gitsune.spellLanguages`                                                                                  | commit area (otherwise the languages from the settings)                                                                 |
| Convention (h)               | `gitsune.convention`, `gitsune.conventionTypes`, `gitsune.conventionScopes`, `gitsune.blockNonConforming` | commit area (`lib/commitConvention.ts`, `CommitConvention.tsx`)                                                         |
| Summary length (h), template | `gitsune.maxSummary`, `commit.template`                                                                   | counter; prefilled message (`#` lines as a hint)                                                                        |
| Hidden, scope on opening (h) | `gitsune.hidden` (several values), `gitsune.defaultScope`                                                 | sidebar, graph labels and history                                                                                       |

- **Automatic fetch, window minimized or hidden**: it is paced by JavaScript timers, which
  webviews slow down then suspend when the window is hidden. `tauri.conf.json` prevents it:
  `backgroundThrottling: disabled` (WKWebView, macOS 14+) and, for WebView2 (Windows),
  `additionalBrowserArgs` (which replaces wry's default options, taken over:
  `msWebOOUI,msPdfOOUI,msSmartScreenProtection`) with
  `--disable-background-timer-throttling`, `--disable-renderer-backgrounding` and the
  `IntensiveWakeUpThrottling` feature disabled. Safety net everywhere (Linux included): when
  coming back to the window (`focus`, `visibilitychange`), an overdue fetch starts at once
  (`RepoView`, `useTabMonitor`).
- **Rule hierarchy** (`rules.rs`, mirror `lib/ruleLevels.ts` for the demo and the display):
  the (h) keys exist at three levels, all in Git configuration. **Common**:
  `<application config>/common.gitconfig` (`RuleFiles::common`), included through
  `[include] path = …` in the global configuration (`~/.gitconfig`, found by
  `identity::global_config_file`) at the first common or workspace rule (before the
  `includeIf`s: for `git`, the last value of a simple key wins), never removed (an empty file
  does no harm). **Workspace**:
  `<application config>/workspaces/<name>-<hash>.gitconfig`, included by Git thanks to
  `[includeIf "gitdir:<folder>/"] path = …` (`gitdir/i:` on Windows, `/` as separator;
  characters `*?[` escaped everywhere, Windows included) added at the first rule; when the
  workspace no longer has a rule, the file stays (empty) with its entry, removed only when the
  workspace is deleted; only the value that targets this file is touched (another `path` of
  the user under the same condition stays). **Repository**: `.git/config`. Gitsune's files
  (common, workspaces) are **regenerated in full** on every save
  (`repo_settings::rules_text`: deterministic text, `[gitsune]` section only, values escaped by
  `config_text::quote_value`) and written in one go (temporary file in the same folder then
  rename); they include nothing and are read on their own. In `~/.gitconfig`, Gitsune only
  adds or removes its `include.path` / `includeIf.<condition>.path` entries (libgit2, which
  only writes to this file); an emptied section loses its header
  (`config_text::prune_empty_sections`: only the header line of that section, if neither key
  nor comment is left until the next header; the rest of the file is kept byte for byte, CRLF
  included; changed under Git's `.gitconfig.lock` lock, through a symbolic link). The
  `gitsune.*` keys of a file included by the user (team rules) are therefore neither taken for
  common rules nor changed. A write failure in `~/.gitconfig` (read-only file…) is only
  logged: Gitsune applies its files anyway, only `git` does not see them. **Migration**: the
  first versions wrote the common rules in `~/.gitconfig` itself; if its own entries
  (`include_depth() == 0`) contain some and the common file does not exist, they are moved
  there (then removed from `~/.gitconfig`, emptied `[gitsune]` header included), once per
  process, at the first read of the common rules (`migrate_once`: then no cost at all when
  opening a repository). Resolution (`rules::effective`):
  lists merged without duplicates; simple values (main branch, scope, fetch, languages,
  summary length) and the convention group (convention, types, scopes, blocking) from the
  closest level that defines them (`gitsune.convention = none` and
  `gitsune.defaultScope = last` are written so as not to inherit; the convention group is only
  defined by `gitsune.convention`: types or blocking alone, leftovers from 0.2, do not count
  and are no longer written without a convention); `gitsune.inherit = false`
  in the repository: only it counts. A single workspace: the most specific among those the UI
  passes (`workspaces`, plain path comparison); libgit2 does not evaluate `includeIf` on a
  file opened on its own.
  `RepoSettingsInfo` gives each level (`settings`, `workspace`, `common`), `inherit` and
  `effective`, read by all the views (lock, graph, commit area, automatic fetch…); a changed
  common or workspace rule reads the loaded repositories again and refreshes the graph of
  those whose effective hidden branches have changed (the patterns are part of the key of the
  `history.rs` cache). Editors: Settings › Common rules (choice of level: common or a
  workspace, also through "Rules…" in Settings › Git › Workspaces) and the repository's
  sections, which show the inherited values with their level.
- **Patterns** (`lib/branchPatterns.ts`, mirror of `repo_settings::glob_match`): `*` matches
  any characters, `/` included, `?` a single one; a pattern targets the short name of a local
  or remote branch, with or without the remote; never tags nor `origin/HEAD`.
- **Hidden branches**: the UI passes the patterns in `LogOptions.hidden` (nothing when the
  sidebar toggle shows them); the engine removes their refs from the walked tips. The patterns
  are part of the `history.rs` snapshot (in-memory cache and `history-order` file, format v2):
  changing patterns or toggling updates the order in pieces, without reading the whole history
  again. HEAD is always walked.
- **Jira** (optional; `jira` module of the Bestiaire kit, see below, wrapped by
  `src-tauri/src/jira.rs`): Cloud sites (e-mail + API token) or Server / Data Center (personal
  token, username + password, anonymous), hosting chosen by the user; an internal server
  (private address), or a site reached through a VPN or a corporate proxy (Zscaler…) that
  answers with a private address, must be declared "Local network or corporate proxy"
  (`localNetwork`, offered for every site type), otherwise the kit's client refuses it
  (`blocked`). A site declared Server / Data Center that is actually Jira Cloud (410 on the old
  search, removed from Cloud) is recognized by the kit, which switches to
  `/rest/api/3/search/jql`; the connection test reports it. The sites, without secrets, are
  kept by the UI (`store/jira.ts`); the token goes to the keyring (`jira:<site>:token`) and
  never comes back out to the UI; each command gives the site to the kit's connector (a single
  one, shared, sites added or replaced under a lock). Each active site adds a link rule
  (`lib/jira.ts`) that spots its keys; visible tickets are requested in batches
  (`key in (…)`, keys not found removed then the request run again), cached
  (`store/jiraIssues.ts`, 10 min) and the site is not queried again for 2 min after an error.
  "My work": the kit's `my_issues` (assigned, not done). Tickets in the kit's format
  (`JiraIssue` from `@bestiaire/connectors`).
- **Comparison** (`compare.rs`): two revisions resolved by `revparse` (branch, tag, SHA,
  `stash@{n}`, `HEAD~3`), tree-to-tree diff (`diff::range_diff`, renames detected), direct or
  from the divergence point (`merge_base`), gap in commits through `graph_ahead_behind`. A
  file's diff goes through `DiffTarget::Range`. Checking out files (`checkout_files`, like
  `git checkout <rev> -- files`: index and working copy, paths checked by `ai::safe_path`,
  those absent from the revision deleted) and patch of the chosen files (`compare_patch`,
  applicable with `git apply`). UI: `CompareView` view (loaded on demand), virtualized list.
- **Signing** (`signing.rs`): like Git, the commit is written into a buffer
  (`commit_create_buffer`), signed (`gpg --status-fd=2 -bsau <key>` on standard input,
  `SIG_CREATED` line required; `ssh-keygen -Y sign -n git -f <key> <file>`, signature in
  `<file>.sig`, a form also expected by replacements such as `op-ssh-sign`; SSH key given in
  clear: temporary file and `-U`; temporary files in `.git`, not in `%TEMP%` where Windows
  redirects the files created by a packaged program such as 1Password from the Store),
  saved (`commit_signed`), then the branch (or detached HEAD) moved forward with its reflog.
  Without `commit.gpgsign`, `repo.commit` as before. Applies to commit, amend, merge commit,
  cherry-pick, revert and their continuation after conflicts (not stashes, nor rebase steps
  that go through libgit2). Passphrases stay with gpg-agent or the SSH agent. Failure:
  `signingFailed` error (program as subject, error output as details). `signing_keys` lists
  `gpg --list-secret-keys --with-colons` and the keys of `~/.ssh`; `test_signing` signs a
  short text. `CommitDetail.signed`: `gpgsig` header present (not verified).

## Shared sources (team hooks and skills)

`gitsune-core/src/sources.rs` (no Tauri: the application passes it its folders) manages
sources: a Git repository or a folder (Windows and UNC paths included) that provides `hooks/`,
`skills/<name>/SKILL.md`, `instructions/<name>.md` (optional header: `title`, `description`,
`applyTo`) and an optional `gitsune-pack.json`. Recognized skill folders (`skill_roots`):
`skills/`, and the assistants' layouts for a source organized like a project,
`.claude/skills/` and `.github/skills/` (otherwise the root, dedicated repository); instructions
in `instructions/` or `.github/instructions/` (`<name>.instructions.md`, Copilot). A source's
`recursive` option ("Subfolders"): skills searched at any (bounded) depth in these folders,
for an arrangement by topic (`skills/dotnet/review/SKILL.md`); a skill keeps the name of its
folder (`dir`, deployed folder, unique per source) and its path in the source (`path`), through
which the engine reads it (`skill_source_dir`).

- **Local copy** in `<application data>/sources/<id>`: a clone checked out at the targeted
  version (detached HEAD) for Git — "stable" channel: highest `vX.Y.Z` tag (no pre-release; a
  repository without tags switches to the continuous channel when added), "continuous" channel:
  `origin/<branch>` (branches offered by `SourcesStore::branches`) — or a copy for a folder,
  made alongside then swapped by renaming (`<id>.prev` keeps the previous one). An offline share
  (`sourceUnavailable`) leaves the last copy in service. The path never changes: global hooks
  and skill links follow updates without copying.
- **Check** at startup (15 s later, without blocking the UI), at the chosen interval (6 h by
  default) and on demand; a single operation at a time (store lock). Git: fetch of branches and
  tags (with direct HTTPS authentication and the accounts), targeted version, log of the commits
  between the two (50 at most). "Automatic" policy: applied at once; "Prompted" (the default as
  soon as the source provides hooks, which is code that runs): reported in the notification
  center, applied by "Update". "Back to" checks out the previous version (Git) or swaps the
  folders back. Fetched hooks are made executable (Unix).
- **Global hooks**: `GlobalHooks.source`; the global folder points to `<copy>/hooks`.
- **Hook templates** (`src/lib/hookTemplates/*.sh`, list in `src/lib/hookTemplates.ts`):
  self-contained `sh` + awk scripts (mawk, macOS's BSD awk, Git for Windows' gawk), configured
  through `git config gitsune.*`. Sorters rewrite the index (`git show :f | awk`,
  `hash-object -w`, `update-index --cacheinfo`) then the working copy only if it has no other
  change; the engine reads the index again after `pre-commit`. Added to an existing hook, a
  template goes into a `( … ) || exit 1` section before the final `exit 0`. Tested for real by
  `crates/gitsune-core/tests/hook_templates.rs` (Unix).
- **Skills**: deployed in `~/.claude/skills/<folder>`, `~/.copilot/skills/<folder>` and
  `~/.agents/skills/<folder>` (`SkillTarget`)
  (assistants chosen per source, skills excluded one by one) through a symbolic link (Unix), a
  `mklink /J` junction (Windows: neither administrator rights nor developer mode) or, failing
  that, a copy. Each deployment is recorded in `sources-manifest.json` (path, mode, FNV-1a
  hashes of the content for copies). Gitsune never touches a folder missing from the manifest
  ("foreign" conflict); a copy changed in place is no longer updated ("Keep mine" /
  "Replace"); "Remove" only removes what it created (a link is removed without touching its
  target).
- **Configuration**: `sources.json` (configuration folder, no secrets); the log records
  additions, checks, updates and deployments, URLs without credentials.

### Items deployed in a repository

`gitsune-core/src/repo_sources.rs` deploys items of a source into a repository, from the
"AI assistants" page of its settings:

- **Destinations**: skill in `.claude/skills/<name>` or `.github/skills/<name>`; hooks;
  instructions as a **managed block** in `AGENTS.md`, `CLAUDE.md`, `CLAUDE.local.md` or
  `.github/copilot-instructions.md`, or as a whole Copilot file
  `.github/instructions/<source>-<name>.instructions.md` (`applyTo` header, `**` by default).
- **Modes**: "local" (for yourself: link, junction or copy, added to `.git/info/exclude`;
  hooks: `core.hooksPath` to the source's copy, refused if another setting exists) or
  "shared" (real files, to commit, never a link; hooks copied into `.githooks`).
  The blocks of `AGENTS.md`, `CLAUDE.md` and the Copilot instructions are always shared, the
  one of `CLAUDE.local.md` always local. Names checked (`safe_skill_dir`), file access through
  `safe_path`; a path already present and unknown to the manifest is never overwritten
  (`foreignPath`).
- **Manifest** `.git/gitsune/deployed.json` (never committed): source, item, destination,
  mode, path, deployed version (and its label), FNV-1a hash of each written file — for a block,
  a single entry: its key and the hash of its content —, ignored version.
- **Managed blocks**:

  ```text
  <!-- gitsune:begin equipe/conventions@v1.4.0 -->
  …content of instructions/conventions.md (without its header)…
  <!-- gitsune:end equipe/conventions -->
  ```

  Added at the end of the file (after a blank line); an update only replaces the block, line
  endings (CRLF) kept; removal only removes the block. Malformed tags (begin without end,
  unexpected end) are an error (`managedBlock`), never repaired. The same parsing exists on the
  UI side (`src/lib/managedBlocks.ts`): "managed block" badge and editor warning when the
  inside of a block is edited.

- **After a source update** (`refresh_repos`, called by the UI for the tabs and recent
  repositories, 50 at most, under the store lock): links and local hooks follow on their own;
  unchanged local copies refreshed; an item changed since its deployment (different hash) is
  never overwritten and becomes a **conflict** ("Keep mine" records the current content as the
  reference, "Take the new version" rewrites, "Show diff"). Shared files are **never** changed
  without consent: the repository's banner offers "View", "Apply" (if needed on a new branch
  `chore/gitsune-sources-<version>`), "Later" (for the session) and "Ignore this version"
  (recorded in the manifest); the written files then wait for a commit.

## Bestiaire kit (code shared by the suite)

The code common to the applications of the suite comes from the `bestiaire` repository, as the
submodule `vendor/bestiaire` (`git submodule update --init` after a clone; documentation:
`vendor/bestiaire/docs/KIT.md`). A defect is fixed **in the `bestiaire` repository**, never in
`vendor/`, then the submodule is bumped (`build(kit): …`), always to a commit of the kit's
`main`: its PRs are squash-merged and their branch deleted, so a branch commit becomes
unreachable and the submodule update fails ("object not found").

- **Rust**: `path` dependencies (`Cargo.toml`, `[workspace.dependencies]`), the submodule
  excluded from the workspace (`exclude = ["vendor"]`, it has its own); `cargo clippy --workspace`
  does not analyze it (the kit's CI). `bestiaire-net`: HTTP client (rustls, user agent
  `Gitsune/x.y.z` through `kit::client_config`, retries on 429 / 503 according to
  `Retry-After`, public internet only unless declared); `bestiaire-connectors`: `github` and
  `jira` modules; `bestiaire-analysis`: reading of SARIF files (Security view, error `invalidSarif`). `src-tauri/src/kit.rs` converts their coded errors (`notFound` →
  `providerNotFound`, `api` → `providerApi`…; new: `ssoRequired`, `rateLimited`,
  `blocked`, `issueNotFound`, `pullRequestNotFound`, `deviceCodeExpired`,
  `authorizationDenied`, `deviceFlowDisabled`) and their types (same serialization as the
  common contract). `bestiaire-ai`: AI layer (providers, streams, Copilot CLI) through the `Ai`
  service of `kit::ai`, which lends it Gitsune's keyring (`SecretStore` adapted to
  `bestiaire-secrets`, same `gitsune` service, same `ai:<provider>` names);
  `kit::ai_error` converts its codes (`aiProvider` replaces `providerApi` for AI,
  `processFailed` → `commandFailed`, `internal` → `task`, `aiKeystore` →
  `keyringUnavailable`; a test checks that every code has its translation). reqwest 0.13 like
  the kit (Azure DevOps, GitLab, Bitbucket and updates keep their client
  `providers::client()`).
- **A GitHub Enterprise Server** is a host entered by the user: the kit's protection against
  local and private addresses is lifted for it (`local_network`), never for github.com.
- **TypeScript**: alias `@bestiaire/*` (`vite.config.ts`, `tsconfig.app.json`) to the sources
  of `vendor/bestiaire/packages/*`. `@bestiaire/connectors` provides the `JiraIssue` type and
  the helpers `suggestDeployment`, `looksLocal`, `atlassianDate`; `@bestiaire/ai` the types of
  the AI layer (`AiProvider`, `AiKeyStatus`, `CopilotStatus`…), the model catalog
  (`catalog.json`, hence `resolveJsonModule` in `tsconfig.app.json`) and `withoutThinking`,
  `withoutFence`, `promptLanguage`. The engines (`tauri.ts`,
  `demo.ts`) only import types from them (chunking, `scripts/check-bundle.mjs`). ESLint and
  Prettier ignore `vendor/`.
- **CI**: `actions/checkout` with `submodules: true`, without a token (the `bestiaire`
  repository is public); `vendor/**` and
  `.gitmodules` in the path filters.

| Taken into the kit                                  | From Gitsune                                                                                   | Wrapper in Gitsune                                                 |
| --------------------------------------------------- | ---------------------------------------------------------------------------------------------- | ------------------------------------------------------------------ |
| `bestiaire_connectors::github`                      | `providers/{github,github_issues,github_review,github_org,my_prs}.rs`, `accounts.rs` (ae9906a) | `providers/github*.rs`, `my_prs.rs`, `github_login.rs`             |
| `bestiaire_connectors::jira`                        | branch `claude/jolly-turing-klsrc2` (2bfee43) `src-tauri/src/jira.rs`                          | `src-tauri/src/jira.rs` (UI taken from the same branch)            |
| `bestiaire-net`                                     | `providers/mod.rs` (`client`, `check_status`, `net_error`)                                     | `kit.rs` (`client_config`)                                         |
| `bestiaire-ai`                                      | `src-tauri/src/ai.rs` (transport), `copilot.rs`, `commands.rs` (`ai_*`, `copilot_*`) (d1e8270) | `ai.rs` (instructions), `commands.rs`, `kit.rs` (`ai`, `ai_error`) |
| `@bestiaire/ai` (catalog, `withoutFence`…)          | `src/lib/assist.ts` (d1e8270)                                                                  | `src/lib/assist.ts` (parsing specific to Gitsune)                  |
| `@bestiaire/connectors` (`hostedRules`, `linkify`…) | `src/lib/links.ts` (ae9906a)                                                                   | `src/lib/links.ts` remains the version in use                      |

## Application log and notification center

- **Files**: `gitsune.log` in the system's log folder (macOS
  `~/Library/Logs/<identifier>`, Windows `%LOCALAPPDATA%\<identifier>\logs`, Linux
  `~/.local/share/<identifier>/logs`), through `tauri-plugin-log`: 1 MB per file, the 5 most
  recent kept, local time. Gitsune's modules at the "info" level, dependencies from "warn"
  (`src-tauri/src/applog.rs`).
- **Content**: every failed command (the single entry point `call` of
  `src/lib/backend/tauri.ts` records it with the repository and the duration), the summary of
  Git operations (fetch, pull, push, commit, checkout…), uncaught UI errors, failures of
  automatic fetches, watcher errors, panics. The `log_frontend` command is limited to 60
  entries per minute.
- **Secrets**: all text goes through `applog::sanitize` before being written (credentials in
  URLs, `Authorization` headers, `Bearer`, GitHub / GitLab / Bitbucket tokens).
- **Retries**: a cut in the middle of a transfer ("early EOF", connection reset, timeout) gives
  the `transportInterrupted` code and a second automatic attempt after 1.5 s
  (`remote::fetch_remote`, hence also a pull's fetch). A failed pull states the step at fault:
  fetch, merge / rebase or hook.
- **Notifications**: `notify.*` and the operations with progress (`src/store/toasts.ts`)
  also feed the history (`src/store/notifications.ts`, 300 entries, persistent), with the
  repository concerned; `notify.flash` serves feedback of no interest for the history
  ("Copied"). The tab bar's bell (`NotificationCenter.tsx`) reads it.
