# Gitsune — notes for agents

Desktop Git client: Tauri 2 + React 19 / TypeScript (Vite) + Rust engine (libgit2 embedded through
`git2`). Windows, macOS and Linux. See docs/ARCHITECTURE.md.

- Engine: `crates/gitsune-core` (no Tauri, testable on its own). Tauri commands, accounts, keyring,
  hosts (GitHub, Azure DevOps, GitLab): `src-tauri/src/`. Transfers (clone, fetch, pull) can also
  go through the external Git on request (`external.rs`, "Git engine" setting, credentials given by
  Gitsune as `GIT_ASKPASS`, recognized by `GITSUNE_ASKPASS`); everything else through libgit2.
- Bestiaire kit: submodule `vendor/bestiaire` (`git submodule update --init` after a clone;
  `vendor/bestiaire/docs/KIT.md`). GitHub (PRs, review, issues, projects, "My work", device-code
  sign-in) and Jira go through `bestiaire-connectors` (`github`, `jira`) and `bestiaire-net` (HTTP
  client): `src-tauri/src/providers/github*.rs`, `jira.rs`, `github_login.rs` are only wrappers,
  `kit.rs` converts errors and types. A defect of the shared code is fixed in the `bestiaire`
  repository, then the submodule is bumped (`build(kit): …`); never a change in `vendor/`. The
  submodule only points at a commit of the kit's `main`: `bestiaire` pull requests are
  squash-merged and their branch deleted, so a branch commit becomes unreachable ("object not
  found" when updating the submodule). Order: merge the kit's PR, bump the submodule to the
  resulting `main` commit, then Gitsune's PR. Cargo: `path` dependencies, `exclude = ["vendor"]`;
  TypeScript: alias `@bestiaire/*` (types only in the engines `tauri.ts` / `demo.ts`). CI:
  `submodules: true`, no token (`bestiaire` is public). Docs: "Bestiaire kit" section of
  docs/ARCHITECTURE.md.
- AI helpers (off by default): the kit's `bestiaire-ai` layer (providers, cancellable streams,
  Copilot CLI, keys `ai:<provider>` in the keyring) through the `Ai` service (`kit::ai`,
  `AppState.ai`); `src-tauri/src/ai.rs` only keeps Gitsune's instructions, the `ai_*` /
  `copilot_*` commands of `commands.rs` only forward, `kit::ai_error` converts the errors (every
  kit code must have its translation, checked by a test). Model catalog and answer parsing:
  `@bestiaire/ai`, read by `src/lib/assist.ts` (prices through `formatPrice`, never a model copied
  into Gitsune). Assistant (local coding agents, Copilot CLI and Claude Code): the kit's
  `bestiaire-agents` layer, `src-tauri/src/assistant.rs` (threads, worktree, local JSONL history,
  event `gitsune://assistant`), panel `AssistantPanel` (lazy), `store/assistant.ts`.
- UI: `src/` (zustand, @tanstack/react-virtual, motion, lucide-react). The UI ↔ engine contract is
  `src/lib/backend/index.ts` + `src/lib/types.ts`; keep `tauri.ts`, `demo.ts` and the Rust
  commands (`src-tauri/src/commands.rs`) aligned. Rust types are serialized in camelCase (enums in
  kebab-case).
- `npm run dev` runs the UI in a browser with the demo engine (`demo.ts`, simulated repositories):
  handy for development and screenshots.
- Operations that change a repository: go through `src/lib/actions.ts` (notification + reload).
- Checks: `npm run format:check && npm run lint && npm run typecheck && npm test` and
  `cargo fmt --all --check && cargo clippy --workspace --all-targets -- -D warnings && cargo test --workspace`
  (on Linux, `src-tauri` requires `dist/`: `mkdir -p dist && touch dist/index.html`).
  `npm run build` also checks the chunking (`scripts/check-bundle.mjs`): the engines `tauri.ts` /
  `demo.ts`, loaded through `await import`, must only depend on types and on modules kept out of
  the "app" chunk (vite.config.ts), otherwise a blank page at startup.
- Secrets: tokens and passphrases only in the system keyring (crate `keyring`), never in a file
  nor sent to the UI.
- Themes: palettes as CSS variables (`src/styles/themes.css`, list in `src/lib/themes.ts`); never
  a hard-coded color in components. Branch colors: `--lane-0` to `--lane-9`.
- Drop-down lists: always `Select` (choice from a list) or `Combobox` (free text + suggestions)
  from `src/components/Select.tsx`, never native `<select>` / `<datalist>` (list drawn by the
  system, outside the theme; forbidden by ESLint).
- Built-in help (F1, taken from Makeneko and Loginu): content as data per language
  (`src/help/fr.ts`, `en.ts`, `sr.ts`, same topics and blocks; `{key:palette}` for a named
  shortcut of `src/lib/shortcuts.ts` (`SHORTCUTS`), never a hard-coded "Ctrl+…").
- Release notes: `CHANGELOG.md`, in English, maintained by release-please (never edit it by
  hand; section titles in `release-please-config.json`), so commit messages and PR titles are
  written in English. Shown after an update (`store/onboarding.ts`) and in the update window
  (`src-tauri/src/updater.rs` reads the files at the release's tag); translated in
  `src/help/changelog/fr.md` and `sr.md` (same versions, sections and items in the same order,
  checked by `releaseNotes.test.ts`): complete them for every version, otherwise it shows in
  English with a note. Commit these translations as `chore(help): …` (type hidden from the
  changelog): as `docs`, the commit would add itself to the version and make the test fail. Every
  `feat`, `fix`, `perf`, `refactor`, `docs` or `build` merged before the release PR adds an item
  to it: complete the translations just before merging that PR. New visible feature: update the
  relevant help topic (all three languages).
- Languages:
  - Documentation in English: this file, `docs/`, issue and PR templates, workflow comments;
    commit messages and PR titles / descriptions too. README, CONTRIBUTING and SECURITY have
    French and Serbian (Latin) copies (`README.fr.md`, `README.sr.md`, …): update all three
    together, with their language switcher.
  - UI texts: French is the typed reference, English and Serbian (Latin) translations are
    mandatory (`src/i18n/locales/`); built-in help in the three languages.
  - Code comments are in French so far: follow the language of the surrounding file. A few
    "React tip" comments (« astuce React : … ») are welcome (the author is learning React).
- PR titles / commits in Conventional Commits.
- CI (public repository: standard runner minutes are not counted; a PR from a fork waits for the
  author's approval): **no CI on pull requests nor commits**, only releases (`release.yml`:
  release-please on `main`; Windows, macOS and Linux installers on a tag; Actions › Release › Run
  workflow, with the tag, to rebuild a platform that failed). Check everything locally before
  pushing, group the commits into a single push, re-read the PR title (Conventional Commits, it
  becomes the squash commit). Merge with "Squash and merge": with a merge commit, release-please
  counts the PR twice (the commit and the merge). `ci.yml`, `ci-macos.yml` and `pr-title.yml` can
  still be run by hand (Actions › Run workflow); to put them back on pull requests, restore their
  triggers (given at the top of each file). Never push an empty commit nor re-run a job for
  nothing. Actions pinned by SHA (`@<sha> # vX.Y.Z`, Dependabot bumps them).
- Public repository, maintained by its author alone: nothing private in a file, a commit message
  or an Actions log (secret, internal address, personal data); logs are public and Actions
  variables are not masked in them (a sensitive value goes into a secret).
- Installers: Windows, Linux and macOS Apple Silicon only; never a macOS Intel (x86_64) nor
  universal installer (Apple drops Intel Macs after macOS 26).

## Performance (to consider in every change)

Target: stay fluid on a repository with 50,000 commits, hundreds of branches and thousands of
changed files. Measure before and after any change on a hot path:
`cargo run --release -p gitsune-core --example perf -- <repository>` (engine), `--example
clone_perf -- <url>` for a clone phase by phase (repository served locally by `git daemon`, to
compare with `git clone`), and a Chromium profile of the demo mode (long tasks, scrolling frames)
for the UI.

- Engine: never a full walk of the history nor a costly call per branch or per file in a loop;
  reuse the caches (`history.rs`: history order, ahead/behind) and read the configuration once.
  Heavy work off the UI thread (`spawn_blocking`), parallelized when useful.
- Network: no request per row or per commit; batch (batches, GraphQL with aliases), defer
  (debounce), cache, and never block the display on the host.
- UI: long lists virtualized (`@tanstack/react-virtual`); rows in `memo` with stable props (no
  function or object recreated on each render); narrow zustand selectors (one field, not the
  whole store); derived computations in `useMemo`; don't rewrite the store when the data has not
  changed.
- Reloads: only re-read what may have changed (status alone after a file write, history only if
  references, HEAD or stashes moved); background tasks spaced out and serialized.
- Heavy, rarely opened views (statistics, conflicts, issues, spell checker, highlighting): loaded
  on demand (`React.lazy`).
- Local publication (without building on Actions) for the Bestiaire site: `npm run publication`
  (`scripts/publication.mjs`, logic tested in `scripts/lib/publication.mjs`) →
  `publication/historique.json` + `publication/<version>/notes.md` + installers; `--release`
  publishes the GitHub release and notifies the site. Release workflow: `verifier` job (release
  already provided, variable `PUBLICATION_LOCALE`). Script shared by the applications of the suite
  (byte-for-byte identical) (own settings: `publication` in package.json): fix it in all of them.
