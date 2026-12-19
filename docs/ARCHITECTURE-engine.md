# Engine architecture (Rust)

Two crates in the Cargo workspace:

| Crate                 | Role                                                                                                                                      |
| --------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| `crates/gitsune-core` | Git engine, **without Tauri**: libgit2 (crate `git2`) built with OpenSSL and libssh2, testable on its own (`cargo test -p gitsune-core`). |
| `src-tauri`           | Desktop application: Tauri commands, accounts and keyring, hosting service APIs, repository watching.                                     |

The types exchanged with the UI (`crates/gitsune-core/src/types.rs`) mirror
`src/lib/types.ts` exactly: camelCase, enums in kebab-case. Each Tauri command
has the snake_case name of a method of `src/lib/backend/index.ts`.

## gitsune-core

Each public function takes the repository path and opens it (`git2::Repository` cannot be
shared between threads; opening is cheap).

| Module      | Content                                                                                                                                                                                                                                                                                                                                                                    |
| ----------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `error`     | Structured error `{ code, subject?, detail? }`: a stable code (camelCase) that the UI translates, the object concerned, the raw technical message. Macros `bail!` and `err!`.                                                                                                                                                                                              |
| `types`     | Serialized types (see above).                                                                                                                                                                                                                                                                                                                                              |
| `repo`      | Opening (including from a subfolder), creation, information (HEAD, state, remotes, number of changes), references with ahead/behind against the tracked branch, history (topological + date revwalk over all branches, tags and HEAD; pagination; stashes optional, without their internal commits).                                                                       |
| `diff`      | Commit details (diff against the first parent, renames), diff of a file (commit, index, working copy; binary, file too large), working copy status.                                                                                                                                                                                                                        |
| `index`     | Staging/unstaging of files and **of hunks** (reversed diff + `Repository::apply` filtered by hunk), discarding changes, commit and amending the last commit.                                                                                                                                                                                                               |
| `ops`       | Checkout (local branch, remote branch → tracking branch, detached commit), branches, merge (fast-forward, `--no-ff`, conflicts left with MERGE_HEAD), rebase (`git2::Rebase`), cherry-pick, revert, reset, tags, and operation in progress: continue, skip, abort.                                                                                                         |
| `conflicts` | Conflicted files (base, ours, theirs, content with markers, side labels depending on the operation); resolution by content or by side.                                                                                                                                                                                                                                     |
| `stash`     | Stashes: list, creation (with untracked files), apply, pop, drop.                                                                                                                                                                                                                                                                                                          |
| `remote`    | Remotes, fetch (with pruning), pull (merge or rebase), push (tracked branch created when needed, tags, "force with lease"), remote branch deletion, clone. Authentication through the `CredentialProvider` trait: SSH agent, the account's key, usual keys of `~/.ssh`, HTTPS token, then Git credential helpers; bounded attempts. Progress limited to one event / 80 ms. |
| `flow`      | Git Flow compatible with `git flow` (AVH): same `gitflow.*` keys, init, start, finish (`--no-ff` merges, tag of releases and hotfixes).                                                                                                                                                                                                                                    |
| `lfs`       | LFS patterns of `.gitattributes`, and `git lfs pull` through the embedded Git (`GitRuntime`, see `scripts/git-bundle.mjs`) or the one on the PATH; the token goes through `GIT_CONFIG_*`, never through the arguments.                                                                                                                                                     |
| `hosted`    | Recognition of the hosting service of a remote URL: GitHub (and Enterprise), Azure DevOps (all URL forms), GitLab (subgroups), Bitbucket, generic.                                                                                                                                                                                                                         |
| `stats`     | Home: summary of recent repositories, activity (commits per day, local time, filtered by addresses), default clone folder.                                                                                                                                                                                                                                                 |
| `ssh`       | Keys of `~/.ssh` (SHA256 fingerprint) and creation of encrypted ed25519 keys (permissions 600).                                                                                                                                                                                                                                                                            |

## src-tauri

| Module        | Content                                                                                                                                                                                                                  |
| ------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `commands`    | The commands. Git work runs in `spawn_blocking`; progress on `gitsune://progress`.                                                                                                                                       |
| `accounts`    | Accounts (GitHub, Azure DevOps, GitLab…) in `accounts.json` (configuration folder); choice of the account for a URL (forced account, otherwise host, Azure organization, owner).                                         |
| `secrets`     | Tokens and passphrases in the system keyring (crate `keyring`: Windows Credential Manager, macOS Keychain, Secret Service on Linux), with an in-memory cache. Never in clear text on disk.                               |
| `credentials` | Concrete `CredentialProvider`, built from the accounts and the keyring.                                                                                                                                                  |
| `providers`   | Hosting service APIs (reqwest, rustls): account verification, the account's repositories, pull requests with reviews and checks (GitHub through GraphQL, Azure DevOps, GitLab), SSH key upload. Tokens never leave Rust. |
| `watch`       | Recursive watching of open repositories (notify, 400 ms batching); ignores files ignored by `.gitignore` and the objects of `.git`; emits `gitsune://repo-changed`.                                                      |

## Checks

```sh
mkdir -p dist && touch dist/index.html   # Linux: generate_context! requires dist/
cargo fmt --all --check
cargo clippy --workspace --all-targets -- -D warnings
cargo test --workspace
```
