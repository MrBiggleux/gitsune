import type { HelpContent } from './types';

/** Help in English. */
export const en: HelpContent = {
  title: 'Help',
  search: 'Search help…',
  noResults: 'No topic matches.',
  groups: {
    use: 'Using Gitsune',
    collaborate: 'Working with a team',
    configure: 'Configuration',
    reference: 'Reference',
  },
  copy: 'Copy',
  copied: 'Copied',
  shortcuts: {
    head: ['Action', 'Shortcut'],
    extra: [
      ['Complete the Conventional Commits type of the summary', 'Tab'],
      ['Check out a branch, apply a stash (sidebar)', 'double-click'],
      ['Menu of a branch, commit, file or tab', 'right-click'],
      [
        'Other terminals, as administrator (Windows)',
        'arrow or right-click on the Terminal button',
      ],
      ['Close a dialog, help, a menu or the palette', 'Esc'],
    ],
  },
  topics: {
    start: {
      title: 'Getting started',
      summary: 'Open or clone a repository, find your way around home, tabs and the palette.',
      keywords:
        'open clone create init repository home recent pinned tab group workspace palette quick open label',
      blocks: [
        {
          type: 'p',
          text: 'Gitsune is a desktop Git client: each repository opens in a **tab** with its graph, branches and changes. The Git engine (libgit2) is built in: nothing else to install.',
        },
        {
          type: 'steps',
          items: [
            '**Open** an existing repository ({key:open}), **clone** one ({key:clone}) or **create** a new one from the **+** button of the tab bar. Or **drag** one or more folders onto the window: one tab per repository; a folder that is not one can become one.',
            'When cloning, the **My repositories** tab lists the repositories of your accounts (see [Accounts and hosts](#accounts)); a copied URL is picked up from the clipboard.',
            '**README**: a repository opened in a new tab (clone, folder, recent, palette…) shows its README rendered as on the host (headings, images, badges, tables; setting “Show the README when opening a repository”, Settings › Git), and anytime from the palette or a tab menu (“Show README”). Links to other Markdown files of the repository open there too. A command block (bash, PowerShell, cmd…) has a **Copy** button and a **Run** button: the command, editable (values to fill in such as `<your-token>` are flagged), runs in the chosen terminal at the repository root, after a system confirmation showing its exact text. It comes from the repository: only accept it if you understand it.',
            'Work in the repository: [graph](#graph) in the middle, branches on the left ({key:sidebar}), details and [current changes](#changes) on the right ({key:details}, {key:changes}). When space runs short, the toolbar first hides its labels, then moves the less common commands (statistics, agents, issues, pull requests, Pop, Stash, then folder, terminal and commands) into its **⋯** menu. With **Settings › Appearance › Details panel › Bottom**, like in Fork, the details move under the graph, across the full width: files on the left, **the chosen file’s diff next to them** (the graph stays visible; Esc closes the diff), and for current changes the commit area on the right. Height and columns are resized by dragging their separators; a window that is too short puts them back on the right.',
          ],
        },
        { type: 'h', text: 'Home' },
        {
          type: 'list',
          items: [
            '**Recent and pinned repositories**: branch, changed files, commits ahead or behind, last commit.',
            '**Workspaces**: add the folder where you keep your repositories; Gitsune finds them and shows them as a tree (also in the palette).',
            'An unreadable repository says why: **Folder not found**, **Access denied** (another user’s directory on a shared server) or **Owned by another user** (Git refuses it; open it to trust it). On Windows, a folder created as administrator belongs to the Administrators group: outside an administrator session, Git accepts it only if it is in `safe.directory`; an entry Git recognizes but the embedded engine ignores (different case, `folder/*`) is copied in its exact form, without asking.',
            '**Statistics**: commits over 7 and 30 days, streak, activity map. Your addresses are set in Settings › Statistics.',
            'Back to home: {key:home}.',
          ],
        },
        { type: 'h', text: 'Tabs and groups' },
        {
          type: 'list',
          items: [
            '**Quick open** a known repository: {key:quickOpen}; next tab: {key:next}; n-th tab: {key:goto}; close: {key:close}.',
            '**Right-click** a tab: rename it, put it in a **group** (name, color, collapse), give it a **label** (Personal, Work…).',
            'Reorder: drag and drop, or {key:moveTab}.',
            'Tab badges show commits to pull or push, changed files and conflicts, even in the background. **Right-click a tab**: fetch, pull and push its repository (even when it is not shown), open it on GitHub, its folder or a terminal, group and labels (submenus). The same menu, without the commands that need an open repository, comes up when right-clicking a repository on the home page (recent, workspaces). The branch name can be hidden to lighten the bar (right-click the tab bar, or Settings › Appearance): it stays in the tooltip.',
            '**Tabs on the side** (Settings › Appearance, or right-click the tab bar): a vertical panel on the left, like in a browser, with search, home, tabs and their groups. Drag its edge to resize it; the button at the top collapses it to the repositories’ initials (a dot flags what is waiting: pull, push, changes).',
            '**Repository icon**: repository settings › **Appearance** (also from right-clicking a tab › “Repository settings…”): an icon from the catalog and its color, or a **repository SVG** (project logo, picked among tracked files), shown in the tab, on the home page and in quick open; with collapsed side tabs, it replaces the initial. The tab name can be changed there too. Groups become color dots there, their name in the tooltip.',
          ],
        },
        {
          type: 'tip',
          text: 'The **command palette** ({key:palette}) finds everything: repository actions, branches, tabs, recent repositories, workspaces and accounts. Type a few letters, even out of order.',
        },
      ],
    },
    graph: {
      title: 'Graph and history',
      summary: 'Read the history, find a commit, filter branches and view a diff.',
      keywords:
        'graph history commit search sha author scope current branch hidden issues column diff split unified cherry-pick revert reset statistics explorer file tree files browse revision interactive rebase reorder squash fixup reword drop meld commits orig_head',
      blocks: [
        {
          type: 'p',
          text: 'The graph shows the commits of every branch, colored by branch, with labels for branches (local and remote together), tags and stashes. It loads page by page: even a repository with tens of thousands of commits stays smooth.',
        },
        {
          type: 'list',
          items: [
            '**Search** by message, author or SHA in the graph field: {key:searchNext} to move between matches.',
            '**Scope**: all branches, the current branch only, local or remote branches. Right-click a branch: “Show only this branch”.',
            '**Hidden branches** (`dependabot/*`…): set in the [repository settings](#repoSettings); a sidebar button shows them for a quick look.',
            '**Issues column**: the issues mentioned by each commit (`#12`, `AB#123`…), with their title and state. Turn it on in Settings › Appearance.',
          ],
        },
        { type: 'h', text: 'A commit' },
        {
          type: 'list',
          items: [
            '**Select** a commit: message, author, parents, “Signed” badge and changed files appear on the right. The description is rendered as **Markdown** (lists, `code`, links…); clicking an address emails the author (or opens their GitHub profile for a “noreply” address). Drag the separator below the message to share the space with the file list.',
            '**Click a file** to see its diff, unified or side by side, with syntax highlighting, context lines, whitespace symbols and **line wrapping** for long lines (otherwise the view scrolls horizontally: Shift + wheel). {key:diffChange}: next change; {key:diffFile}: next file; {key:diffBack}: back to the graph. {key:find}: **search the diff**, every line included (not only the displayed ones); {key:findNext} or Enter / Shift+Enter to move between results, “Aa” to match case, Esc to close.',
            '**Right-click** a commit: checkout, new branch or tag here, cherry-pick, merge, rebase, revert, reset (soft, mixed, hard), copy the SHA or the message.',
          ],
        },
        { type: 'h', text: 'Comparing two revisions' },
        {
          type: 'list',
          items: [
            '**Compare** two branches, tags, commits or stashes: right-click › “Compare with main” (the current branch) or “Compare from here…”, or the command palette ({key:palette}) › “Compare revisions…”. The **From** and **To** fields also accept a SHA, `stash@{0}` or `HEAD~3`.',
            '**Direct** shows every difference between the two; **Since divergence**, only what the second brings since their common ancestor. Each file’s diff shows on the right.',
            '**Preparing a hotfix**: from the hotfix branch, compare it with the branch holding the fixes, check the files you need, then **Extract**: they take their content from that revision, in the working copy and the index, ready to be committed (a file missing from the revision is deleted; Gitsune warns if locally modified files would be replaced).',
            'For the checked files, also: **copy paths**, **copy the patch** or **save it** (applies with `git apply`).',
          ],
        },
        { type: 'h', text: 'Explore files' },
        {
          type: 'list',
          items: [
            '**Explorer**: command palette ({key:palette}) › “Explore repository files”, a tab or repository menu, or right-click a commit, branch or tag › “Explore files here”. The revision’s file tree shows on the left, folder by folder; the chosen file on the right, with syntax highlighting, image preview, a link’s target or a submodule’s commit.',
            'The **Revision** field accepts a branch, tag, SHA or `HEAD~3` (empty: HEAD); the shown file stays open if it exists in the new revision. **Search for a file** finds a file by name in the whole tree (several words allowed, Enter opens the first). From a file: copy its path, open its **blame** at this version or its **history**. Right-click a file of a commit › “Show in explorer”. The explorer reads commits: the working copy is never modified.',
          ],
        },
        { type: 'h', text: 'Interactive rebase' },
        {
          type: 'list',
          items: [
            '**Interactive rebase**: right-click a commit of the branch › “Interactive rebase from here…” (that commit and the following ones), or the palette ({key:palette}) › “Interactive rebase of recent commits…” (those not pushed yet, otherwise the last ten). Commits are listed newest to oldest, as in the graph.',
            'For each commit: **Keep**, **Reword** (new message), **Squash** into the kept commit just below (messages combined and editable; fixup: its message only) or **Drop**. Reorder by dragging the handle, with the arrows, or Alt+↑/↓; from the keyboard, p, r, s, f and d choose the action, as in `git rebase -i`.',
            'Gitsune computes everything without touching the branch or the files, then applies it at once. If a commit no longer applies at its new place, **nothing is changed**: the conflict and its files are shown, and the list stays editable. The previous version remains available as `ORIG_HEAD`. A cloud marks commits already pushed: rewriting them will require a force push (force-with-lease). The `pre-rebase`, `commit-msg` and `post-rewrite` hooks run; commits are signed if the repository requires it.',
          ],
        },
        {
          type: 'tip',
          text: 'Repository **statistics** (activity, authors, working hours, per branch) open from the palette ({key:palette}, “Statistics”).',
        },
      ],
    },
    changes: {
      title: 'Changes and commits',
      summary: 'Stage files or hunks, write the message, commit and push.',
      keywords:
        'stage unstage hunk line lines pick selection partial discard commit amend message summary convention conventional commits ai claude artificial intelligence spell checker template signing push',
      blocks: [
        {
          type: 'p',
          text: '**Current changes** ({key:changes}) appear at the top of the graph and in the right panel: **unstaged** files on one side, **staged** files (ready to commit) on the other.',
        },
        {
          type: 'steps',
          items: [
            '**Stage** a file (hover button or right-click), several at once (**Ctrl + click** to add or remove a file, **Shift + click** for a range, Ctrl or Shift + click on a tree folder for all its content; the header and the right-click then offer “Stage the N selected files”), everything at once (“Stage all”), or only some **hunks** from the file diff (“Stage hunk”). With **Ignore whitespace**, Stage hunk, Discard and line selection only take the changes shown: whitespace-only changes stay where they are.',
            '**Line by line**: in the diff of a changed file, click the margin (line numbers) of the added or removed lines to take; **Shift+click** picks a range, **dragging** takes several. The bar at the bottom then offers “Stage lines”, “Unstage lines” on the staged side, or “Discard lines”; right-click a line for that line only. Esc clears the selection.',
            '**Write the summary** of the commit, then an optional description (Markdown allowed). The commit area shows the target branch; a padlock marks a protected branch.',
            '**Commit** ({key:commit}), or “Commit and push” in one go. “Amend” replaces the last commit.',
            '**AI co-author** (“No AI” list right of the author): Claude, GitHub Copilot, Cursor, or a co-author added in Settings › Git (“Name <address>”, for Codex, Gemini…). The message gets the `Co-authored-by` line, which GitHub, GitLab and Azure DevOps show with the commit. The choice is kept for the repository’s next commits, until Gitsune is closed.',
          ],
        },
        {
          type: 'list',
          items: [
            '**Discarding** a change (file, hunk or lines) asks for confirmation: it is lost. A file where only line endings (CRLF / LF), the encoding or permissions changed can be discarded too: it is rewritten from the index.',
            '**Conventional Commits**: if the repository follows the convention (see [repository settings](#repoSettings)), the summary is checked and Tab completes the suggested type.',
            '**AI-written message**: the ✦ button of the summary writes the message from the staged diff and the style of recent commits (including the repository convention); click again to stop. The magnifier button, next to Amend, **reviews** the staged changes before committing. See [AI helpers](#assist).',
            '**Spell checker**: underlined words, right-click for suggestions or to add to the dictionary. Languages in Settings › Spelling (or per repository).',
            '**Signing** commits (OpenPGP, SSH, X.509): turn it on in the repository settings, Signing section.',
            '**Broken references**: a branch (often a remote one) or a tag pointing to a commit missing from the copy (interrupted fetch, partial clone, missing `alternates` folder, damaged repository) no longer prevents opening the repository; a banner reports it, and **Repair** removes it then fetches (remote branches come back). The palette also offers “Check the repository”. A broken current branch cannot be removed: switch branches, then fetch, or clone again.',
            '**Stash**: put changes aside (Stash button of the toolbar) and get them back later (Pop, or double-click in the sidebar). A **click** on a stash (sidebar or graph) shows its changes, untracked files included, and each file’s diff; Apply, Pop and Drop are above the list. The stash window also offers **Keep the changes in the current changes** (unchecked by default): the stash keeps a copy, and the working copy does not change. Gitsune checks what the stash contains: it reports how many files were taken, removes an empty stash without touching anything, and flags any file that was not taken (it stays in the current changes, never erased).',
            'The **selected stash** is highlighted in the sidebar, with its age and number (#0: the most recent): several stashes with the same message (“temp”, “wip”) are told apart at a glance.',
            '**Untracked files**: not included in a stash by default, like `git stash` (the window shows how many). An untracked folder is taken whole then deleted: on a tool cache missing from .gitignore (`.angular/`, `dist/`), stash and pop become very slow, better add it to .gitignore. “Stash and retry” only includes untracked files when one of them is involved.',
            '**With the keyboard**: after a click in a file list (current changes, commit, stash), **Up** and **Down** open the next file and its diff, **Home** and **End** the first and the last.',
          ],
        },
        {
          type: 'tip',
          text: 'Added and removed lines per file are off by default (faster on large repositories): Settings › Appearance, “Changed line counts”.',
        },
      ],
    },
    branches: {
      title: 'Branches and tags',
      summary: 'Create, track, merge, rebase and clean up branches.',
      keywords:
        'branch checkout create rename delete tracked upstream tracking merge rebase squash merged protected tag stash cleanup main worktree worktrees working copy agent',
      blocks: [
        {
          type: 'p',
          text: 'The sidebar ({key:sidebar}) lists local branches, remotes, pull requests, issues, submodules, tags and stashes. **Double-click** a branch to check it out; **right-click** for every action, including **Open on GitHub** (or GitLab, Azure DevOps, Bitbucket): the branch’s page on its remote’s host (published branches only). **Right-click a section title** to hide it (or show one again); the shown sections are also listed in [Settings › Appearance](#settings).',
        },
        {
          type: 'list',
          items: [
            '**Create** a branch: **Branch** button of the toolbar, or “New branch here…” on a commit.',
            '**Push** from the menu of any local branch, not only the current one: to its upstream, or **published** to the main remote (it then tracks it).',
            '**Clean up local branches** (right-click on the “Local branches” title, Branch button menu or palette): branches merged into the main branch (checked by default) and those whose remote branch was deleted (to check if their work is not merged), deleted at once. Neither the current branch nor the main branches are listed. Deletion is forced (`-D`): a branch merged by squash or rebase, or into the main branch while on another branch, goes too.',
            '**Tracked branch** (upstream): change it with “Tracked branch…”; its commits to pull or push are shown next to the name. When deleting the local branch, a checkbox (unchecked) also deletes its tracked branch on the server.',
            '**Merge** (also `--no-ff`) and **rebase** from a branch menu; a conflict opens the [resolution assistant](#conflicts).',
            '**Tags**: “New tag here…” on a commit, then “Push tags”. When deleting a tag, a checkbox (unchecked) also deletes it on the server.',
          ],
        },
        { type: 'h', text: 'After a pull request is merged' },
        {
          type: 'list',
          items: [
            'When the **tracked branch was deleted** on the server, a banner offers to switch to the main branch and update it, then to delete the old branch.',
            'Gitsune detects merges **by squash** and **by rebase**: the branch is marked “merged”, and its menu offers “Delete (merged into main)”. **Merged remote branches** option (Settings › Appearance, off by default as it costs more): the same icon on remote branches already merged into their remote’s main branch, to delete from the server.',
            '**Protected branches** (repository settings, or [common rules](#repoSettings) for all repositories or a workspace) show a padlock: Gitsune asks for confirmation before deleting them or force pushing to them.',
          ],
        },
        { type: 'h', text: 'Worktrees' },
        {
          type: 'list',
          items: [
            'A **worktree** is another working copy of the same repository, on its own branch: review a PR, fix an urgent bug or let an AI agent work, without leaving your branch or stashing your changes.',
            'The **Worktrees** section of the sidebar lists them with their branch: main copy, worktrees created by an agent (Claude Code, Codex…: robot icon), missing folder (to clean up). **Double-click**: open it in a tab; **right-click**: folder, terminal, lock, delete.',
            '**Create**: the section’s **+** button, “New worktree on this branch…” in a branch menu, or “Review in a worktree…” on a pull request. A remote branch gives a local branch tracking it; the folder is suggested next to the repository (`<repository>.worktrees/<branch>`).',
            '**Delete** removes the folder, not the branch; if uncommitted changes remain, a second confirmation says so clearly. A **locked** worktree is neither deleted nor cleaned up.',
            'A branch checked out in another worktree has a small icon: Git does not allow checking it out twice.',
          ],
        },
        {
          type: 'tip',
          text: 'For a feature / release / hotfix branching model, see [Git Flow](#flow).',
        },
      ],
    },
    conflicts: {
      title: 'Resolving conflicts',
      summary: 'Finish a merge, rebase or cherry-pick interrupted by conflicts.',
      keywords:
        'conflict merge rebase cherry-pick revert continue skip abort ours theirs both base diff3 resolution winmerge beyond compare araxis kdiff3 meld',
      blocks: [
        {
          type: 'p',
          text: 'When an operation stops on conflicts, a **banner** above the graph says so, with the number of files to resolve and the **Resolve**, **Continue**, **Skip** (rebase) and **Abort** buttons.',
        },
        {
          type: 'steps',
          items: [
            '**Resolve** opens the assistant, file by file and conflict by conflict.',
            'For each conflict, pick **ours** (current branch), **theirs** (merged or replayed branch), **both** (in either order) or the **base**; the buttons carry each branch’s name. The result stays editable by hand; if it still contains `<<<<<<<` / `>>>>>>>` markers, Gitsune warns before marking it resolved. Same options as diffs: ignored whitespace, invisible symbols, line wrapping, highlighting.',
            '**External tool**: with a merge tool chosen in Settings › Git (WinMerge, Beyond Compare, Araxis Merge, KDiff3, Meld, P4Merge, Sublime Merge, VS Code… or any other with its arguments), “Open in…” resolves the file there; when it closes, Gitsune reads the result and offers to mark it as resolved.',
            '**Suggest with AI**: one suggestion per conflict, with its explanation, joins the choices (**AI** button); “Keep the AI suggestions” takes them all, to review in the result ([AI helpers](#assist)).',
            'A resolved file is staged. When everything is resolved, **Continue** finishes the operation (the merge commit, the next rebase step…).',
          ],
        },
        {
          type: 'tip',
          text: '**Abort** puts the repository back as it was before the operation: nothing that was committed is lost.',
        },
      ],
    },
    history: {
      title: 'Blame and history',
      summary: 'Who wrote each line, the commits of a file and the versions of a line.',
      keywords:
        'blame annotate annotation author line history file log follow rename pull request pr origin previous version',
      blocks: [
        {
          type: 'p',
          text: 'From the **right-click** menu of a file (current changes or commit detail), or the buttons in its diff header: **Blame** and **File history**.',
        },
        {
          type: 'list',
          items: [
            '**Blame**: for each block of lines, the author, the commit and its date; the colored bar is stronger for recent changes. Lines not committed yet are marked. A click opens the commit card: message, author, **originating pull request** (looked up on GitHub or GitLab for that commit only), “Show in graph”, “File diff”.',
            '**Blame before this commit**: annotates the previous version (renames followed), to go back in time step by step.',
            '**History of this line** (right-click a line): its successive versions, from the most recent one to the one that created it, even across insertions above it or a file rename.',
            '**File history**: the commits of the current branch that change it, with the diff of each; “Follow renames” continues under the previous name. The list loads page by page as you scroll down.',
          ],
        },
        {
          type: 'tip',
          text: 'The `#123` references of a commit message are clickable: a pull request merged with “squash” is often mentioned there.',
        },
      ],
    },
    remotes: {
      title: 'Fetch, pull and push',
      summary: 'Get and send commits, set the pull strategy and automatic fetch.',
      keywords:
        'remote fetch pull push rebase merge fast-forward ff-only force push force-with-lease prune automatic background primary main add remote',
      blocks: [
        {
          type: 'list',
          items: [
            '**Fetch** gets the news from every remote (pruning deleted branches); **Pull** brings them into the current branch; **Push** sends your commits.',
            '**One operation at a time** per repository: during a pull, a push, a fetch, a stash, a checkout…, its button spins and the other commands wait; an operation started meanwhile is refused with a message, and half-written files do not show up in the current changes. The automatic fetch blocks nothing: a requested operation waits for it to finish.',
            '**Host status**: the GitHub (Bitbucket, Azure DevOps, GitLab.com) button on the right of the toolbar shows a colored dot for its status (green: all is well, yellow: slowdowns, orange: partial outage, red: major outage, blue: maintenance). Its arrow shows ongoing incidents, affected services and a link to the status page. The public page is read without an account, every 5 minutes at most, and only while a repository of that host is shown; a failed fetch, pull or push mentions it. No status for a self-hosted server (GitHub Enterprise Server…).',
            '**Pull strategy**: merge, rebase or fast-forward only. Global in Settings › Git, or per repository (Pull button menu, or [repository settings](#repoSettings)).',
            '**Local changes protected**: a pull, merge, checkout (branch or commit), rebase, cherry-pick, revert or stash apply that would overwrite a locally modified file is refused without touching anything, listing the files involved. **Stash and retry** sets them aside, runs the operation again, then reapplies them (pop); on conflicts, the stash is kept.',
            '**Force push**: first checks that the remote branch has not moved since your last fetch, so you do not overwrite someone else’s work.',
            '**Several remotes**: “Push to” (menu of the Push button, of a branch or of a tab) sends the branch to the chosen remote; a branch without an upstream then tracks it on that remote. The Fetch button’s menu fetches a single remote; “tracked” marks the upstream’s remote.',
            '**Create pull request** (menu of the Push button or of a branch): opens the creation page on the chosen remote’s host (GitHub, GitLab, Azure DevOps, Bitbucket), toward its default branch. The branch is pushed there first if it is not there yet, or if it has commits to push.',
            '**Automatic fetch**: every N minutes, also for background tabs (their badges stay up to date) and while the window is minimized. Settings › Git, or per repository. A repository with several remotes fetches them all, even when one fails (unreachable SSH host, rejected key): the error names that remote. A server that stops answering is dropped after 90 seconds without holding up the other tabs; a failed automatic fetch waits for the next interval. **Fetch all tabs**: right-click the tab bar or use the command palette ({key:palette}); “Fetch the group’s tabs” in a group’s menu. **Fetch with pull and push** (Settings › Git): a pull fetches every remote and a push is followed by a fetch; in the sidebar, each branch’s commits to pull (blue) and to push (green) stay up to date.',
            '**Remotes**: add them from the sidebar (+ button or right-click the section title), picking the repository in **My repositories** (the list from your accounts, as when cloning: double-click to add it) or typing its URL. The suggested name is `origin` if free, otherwise the repository owner; the protocol (HTTPS or SSH) follows the existing remotes. The new remote is fetched right away. **Primary remote**: pull requests, issues, “Open on…” links, host status and avatars go through it; by default `origin`, otherwise the first hosted remote. To make a repository created on Azure DevOps work with GitHub, right-click the GitHub remote › **Set as primary remote** (or the star in the repository settings, or the checkbox in the add dialog); a star marks it in the sidebar. The choice is kept in the repository’s `.git/config` (`gitsune.primaryRemote`) and follows the remote when it is renamed. Their account is chosen in the repository settings, “Remotes and accounts” section. **Open on GitHub** (Azure DevOps, GitLab…): button on the right of the toolbar (right-click for the other remotes), a tab’s menu or the command palette.',
          ],
        },
        {
          type: 'tip',
          text: 'A network drop during a transfer is retried once automatically. Error details stay in the notification center (the bell) and in the application log.',
        },
      ],
    },
    accounts: {
      title: 'Accounts and hosts',
      summary:
        'GitHub, Azure DevOps, GitLab, Bitbucket: tokens, SSH keys and account per repository.',
      keywords:
        'account github gitlab azure devops bitbucket enterprise token keychain ssh key ed25519 agent identity author oauth device code sign in saml sso rate limit',
      blocks: [
        {
          type: 'p',
          text: 'Add your accounts in Settings › **Accounts** (also from the tab bar button). Tokens are kept in the **system keychain**, never in a file.',
        },
        {
          type: 'list',
          items: [
            '**Several accounts** per host: each remote’s account is chosen in the repository settings (Remotes), so two remotes on the same host can each use their own; otherwise the first account of the host is used. **Submodules** have their own account too (same section, or “Account…” in their menu): otherwise the one of the repository remote sharing their host and owner, not necessarily `origin`’s. **Verify access**, when editing a remote, tests the URL and the account without fetching anything.',
            '**SSH keys** (Settings › SSH keys): SSH agent, key per account, ed25519 key creation (passphrase in the keychain) or adding an existing key (`.pub`, left where it is), copying the public key to the clipboard, sending it to GitHub (token scope “write:public_key”; if it fails, Gitsune offers to open GitHub’s page with the key copied). Organization with SSO (SAML): authorize the key and the token for the organization (“Configure SSO”). A key’s bin icon **deletes** it from disk (private key and `.pub`, after confirmation), with its passphrase and its link to accounts.',
            '**GitHub**: a personal access token (classic or fine-grained), or, when Gitsune offers it, code sign-in with **Sign in with GitHub** (github.com): the code is copied and the GitHub page opens; paste it, then authorize Gitsune; the token obtained goes to the keychain, like a personal token. SAML-protected organization: authorize the token for it (“Configure SSO”), Gitsune tells you so. Rate limit reached: Gitsune waits and tries again, and warns you if it persists.',
            '**Azure DevOps**: three ways to sign in. **Token (PAT)**; **Microsoft (SSO)** for dev.azure.com: “Sign in with Microsoft” copies a code and opens the sign-in page, where you sign in with your work account (MFA, conditional access); the session is kept in the keychain and renewed on its own. **Windows account** for an Azure DevOps Server: server address and collection path (`tfs/DefaultCollection`), then your Windows session (Kerberos or NTLM) is used, with no password or token — Windows only, over HTTPS.',
            '**Git identity** (name and email of commits): global in Settings › Git, or per repository.',
            'A missing token **scope** (issues, projects…) is reported by name, to add at the host; for a classic GitHub token, “Verify” also lists the missing ones. “Verify” (GitHub, GitLab, Azure DevOps, Bitbucket) tests the token before saving, fills in the username and offers the account’s public address; for Bitbucket, first enter your username (app password) or the account address (API token).',
          ],
        },
      ],
    },
    pullRequests: {
      title: 'Pull requests and issues',
      summary: 'Follow PRs, their reviews and checks, manage issues and boards.',
      keywords:
        'pull request pr review comment approve request changes thread discussion resolve ai checks ci stack issues boards projects azure boards gitlab bitbucket labels',
      blocks: [
        {
          type: 'list',
          items: [
            '**Pull requests** (GitHub, Azure DevOps, GitLab): toolbar button or sidebar. Review state, detailed checks (CI), branch checkout, closed PRs.',
            '**Stacks**: PRs built on top of each other are grouped.',
            '**My work**: a home action. On the left, the branches of your recent repositories waiting for a push (commits ahead) or never pushed (yours, not merged yet), and pending stashes; **Push** on the current branch, double-click to open the repository. On the right, **your open pull requests** and **review requests**, across all your GitHub, GitLab and Azure DevOps accounts (a few requests per account, kept 5 minutes; **Refresh** reloads them). A PR opens for review in Gitsune: in its local clone, found among recent repositories and workspaces from their remotes; otherwise Gitsune offers to clone it (with the right account) and then opens the review. **Requested reviews** are checked every 10 minutes: their number shows as a badge on the My work action, and each new request gives a notification (Settings › Git, “Watch requested reviews”). With a connected Jira site (Settings › Links and issues), the **Jira tickets assigned to you** and not done yet show under the branches, most recently updated first (click: open in Jira).',
            '**Organization pull requests** (GitHub, GitLab, Azure DevOps): the home page’s **Pull requests** action, or the palette. Choose the account and the organization (a GitLab **group**, subgroups included, or an Azure DevOps **project**), then filter repositories by name (filter saved in the account, also editable in Accounts, and applied to the clone repository list, with **Show all** to ignore it): contained text or a pattern with `*` (`team-*`, `*-api`), several patterns separated by spaces, `!pattern` to exclude. All open pull requests of the kept repositories show in a single list: **Review requested** (flagged with an orange bar), **Mine**, drafts can be hidden, search and sort; a click opens its **review in Gitsune**, as in My work (clone offered if there is none); right-click for the browser. Only repositories with open PRs are queried, in batches; the repository list is kept 30 minutes (**Refresh** reads it again). Without a filter, a very large organization is not read automatically.',
            '**Review a PR** (GitHub, GitLab, Azure DevOps): a card’s **Review** button, or its title. **Conversation** tab: description, comments, reviews and discussion threads (reply, resolve, “Show in the diff”). **Files** tab: diff of every file, **unified or side by side**, flat list or **tree** (same settings as the diff view and the other lists), whitespace ignored, invisible symbols and line wrapping above the list, list width adjustable with the splitter; {key:find} searches every file, and expands the result’s file if it was collapsed; a file’s **Viewed** box collapses and dims it, to resume the review later (“viewed / total” progress above the list): kept by GitHub, remembered on this computer for GitLab and Azure DevOps; a file changed since is flagged **Changed since**; a file too large for the host (no diff) can be shown with **Show the diff**, computed in your copy (PR commits fetched); the **+** shown when hovering a line comments on it (Shift+click another **+** for a range). Line comments stay **pending** until **Finish review**: a summary, then **Comment**, **Approve** or **Request changes** (summary required); everything is sent at once. On your own PR, only commenting is possible. “Open threads” shows only unresolved threads.',
            '**GitLab**: comments are sent as drafts published at once, then the approval; no “Request changes” (missing from GitLab’s API). **Azure DevOps**: “Request changes” votes “Waiting for author”; the diff is computed in the local repository: **fetch** if Gitsune reports missing commits.',
            '**Review the PR with AI** (AI features on): the AI reads the diff, the title and the description, and suggests remarks (blocking, to check, suggestion) on their line, with a summary. **Add to my review** turns one into a pending, editable comment; the summary can fill the review’s. Nothing is posted without you ([AI helpers](#assist)).',
            '**Issues** (GitHub, GitLab, Azure Boards, Bitbucket): from the palette ({key:palette}, “Issues”): filters, details and comments, creation, closing, labels, assignees, branch for an issue.',
            '**Boards**: GitHub Projects, GitLab boards and Azure Boards, with drag and drop of cards. On GitHub, **New project** (+ button) creates one, linked to the repository, with Todo, In Progress and Done columns (`project` scope).',
          ],
        },
        {
          type: 'tip',
          text: 'References like `#12`, `!34`, `AB#12` in commit messages become links, like web and e-mail addresses (opened in the mail app); add your own rules (Jira, Linear…) in Settings › Links and issues. **Jira connector** (optional, same section): a Jira site (Cloud or self-hosted, token kept in the keychain and only sent to the address it was entered for: enter it again after changing the address) finds its keys (`GSN-42`) and their chips show the title, the status in color, the type, the priority and the assignee, on hover and in the commit details. An internal Jira server (private address, `localhost`), or a Jira Cloud site reached through a VPN or corporate proxy (Zscaler, Netskope…) that answers with a private address, needs “Local network or corporate proxy” checked in its settings: otherwise Gitsune refuses such addresses. A site declared “Server / Data Center” that is actually Jira Cloud is still queried correctly.',
        },
      ],
    },
    security: {
      title: 'Security',
      summary:
        'GitHub Advanced Security alerts (code scanning, Dependabot, secrets) and SARIF files.',
      keywords:
        'security ghas github advanced security code scanning codeql dependabot dependencies vulnerabilities secret scanning secrets sarif ci analysis alert dependency review artifact actions introduced fixed diff marker',
      blocks: [
        {
          type: 'p',
          text: 'The toolbar’s **Security** button (GitHub repository) or the palette ({key:palette}) opens the Security view. Nothing is read from GitHub before it opens; each list is kept for five minutes, **Refresh** reads it again.',
        },
        {
          type: 'list',
          items: [
            '**Code scanning** (CodeQL or another tool): the open alerts of **this branch**, of **its PR** (pull request opened from the branch) or of the **default branch**. CodeQL’s default setup only analyzes the default branch, protected branches and pull requests to them: a working branch is seen through its PR.',
            '**Dependabot**: vulnerable dependencies of the default branch (package, advisory, manifest).',
            '**Secrets**: published secrets detected in the repository (often reserved to admins). Gitsune never reads their value.',
            '**SARIF file**: results of an analysis run elsewhere, usually in CI, while GitHub Advanced Security is not enabled on the repository. Recently opened files stay offered.',
          ],
        },
        {
          type: 'p',
          text: 'The list groups by **severity**, **rule** or **file**. The details show the message, the rule’s help, and for CodeQL the **data flow** from the source to the sink; clicking a location opens the file at the right line (blame). An absolute path from a SARIF produced on another machine is mapped to the repository by its folder name.',
        },
        {
          type: 'list',
          items: [
            '**What the branch changes**: in code scanning, on the branch or its PR, **Introduced** shows the alerts absent from the default branch, **Fixed** those the branch makes go away (still open on the default branch).',
            '**Dependency review** (Dependabot › Branch changes): the dependencies added or removed since the PR’s target branch (otherwise the main branch), with their license and known vulnerabilities. The branch must be pushed to GitHub.',
            '**CI artifacts** (SARIF file): the branch’s GitHub Actions artifacts; Gitsune downloads the chosen archive and merges its `.sarif` files into one report.',
            '**In diffs**: once alerts are loaded (or a SARIF file is open), a badge marks the affected lines; a click opens the Security view on the problem.',
          ],
        },
        {
          type: 'tip',
          text: 'Access refused: GitHub Advanced Security may not be enabled on the repository, or the token lacks the `security_events` scope (classic token) or read permission for the alerts (fine-grained token); see [Accounts](#accounts).',
        },
      ],
    },
    flow: {
      title: 'Git Flow',
      summary: 'Feature, release, hotfix and bugfix branches, compatible with `git flow`.',
      keywords: 'git flow feature release hotfix bugfix develop start finish prefixes',
      blocks: [
        {
          type: 'steps',
          items: [
            '**Initialize** Git Flow in the repository settings, **Git Flow** section: production and development branches, prefixes (`feature/`, `release/`…).',
            '**Start** a branch in this same section, or from the arrow of the toolbar’s **Branch** button: Feature…, Release…, Hotfix… or Bugfix…, and Finish a branch…. When Git Flow is on, the **Flow** badge next to the branch name says so (development and production branches in its tooltip) and opens the same menu; likewise, the **LFS** badge marks a repository that uses Git LFS and opens its settings.',
            '**Finish** it (“Finish a branch…”, or right-click the branch › “Finish feature…”, “Finish release…”: a simplified window): merged into the right branches, tagged for a release or a hotfix.',
            '**Right-click a local branch › Git Flow**: Start feature…, bugfix…, release… or hotfix… (those that start from this branch first: develop for feature, bugfix and release, the production branch for hotfix), and the Git Flow settings.',
          ],
        },
        {
          type: 'tip',
          text: 'The configuration is the one of `git flow` (`gitflow` section of `.git/config`): both tools can be used interchangeably.',
        },
      ],
    },
    repoSettings: {
      title: 'Repository settings',
      summary: 'Settings specific to one repository, stored in its `.git/config`.',
      keywords:
        'settings repository identity remotes signing main branch protected fetching graph hidden messages convention length template common rules workspace inheritance includeif gitconfig',
      blocks: [
        {
          type: 'p',
          text: 'Open them from the palette ({key:palette}, “Repository settings…”). They are stored in the repository’s `.git/config`: `git` reads them too.',
        },
        {
          type: 'table',
          head: ['Section', 'Content'],
          rows: [
            ['Identity', 'Author of the commits of this repository.'],
            ['Remotes and accounts', 'Remote URLs and the account used for each.'],
            ['Signing', 'Sign commits (OpenPGP, SSH, X.509), key, test.'],
            ['Branches', 'Main branch and **protected branches** (patterns like `release/*`).'],
            ['Fetching', 'Pull strategy, pruning, automatic fetch.'],
            ['Git Flow', 'See [Git Flow](#flow).'],
            ['Graph', '**Hidden branches** and graph scope when opening.'],
            ['Hooks', 'See [Hooks and shared sources](#hooks).'],
            ['.gitignore, .gitattributes, LFS', 'See [Files and LFS](#files).'],
            [
              'Messages',
              'Conventional Commits (types, scopes, blocking), summary length, template.',
            ],
            ['AI assistants', 'See [AI assistants](#ai).'],
          ],
        },
        { type: 'h', text: 'Common rules and workspaces' },
        {
          type: 'p',
          text: 'Protected and hidden branches, main branch, graph scope, automatic fetch, spell checker languages, message convention and length can also be set for **all repositories** (Settings › Common rules, a Gitsune file included by `~/.gitconfig`) or for the repositories of a **workspace** (“Rules…” button in Settings › Git › Workspaces, a file Git includes with `includeIf`).',
        },
        {
          type: 'list',
          items: [
            '**Lists** (protected, hidden branches): they add up. An inherited value is shown with its level (“common”, “workspace: …”) and is changed at that level.',
            '**Single values** and the **convention** (types, scopes and blocking together): the most specific level wins, repository then workspace then common; “Inherit” takes the one from the level above.',
            '**Do without inherited rules**: uncheck “Apply common and workspace rules” at the top of the sections (`gitsune.inherit = false`).',
          ],
        },
        {
          type: 'tip',
          text: '“Inherit” lets a setting follow the level above, then the global configuration of Gitsune or Git.',
        },
      ],
    },
    hooks: {
      title: 'Hooks and shared sources',
      summary: 'Scripts run by Git, shared between repositories or provided by the team.',
      keywords:
        'hooks pre-commit commit-msg pre-push husky githooks core.hooksPath global shared sources skills team update editor new hook ai claude templates library using csproj ticket deployments workspaces inheritance exception plan',
      blocks: [
        {
          type: 'p',
          text: 'Gitsune runs the hooks of its own operations: commit, merge, rebase, checkout, push… The **Hooks** section of the repository settings shows the active ones and those provided by the repository (`.githooks/`, `.husky/`…).',
        },
        {
          type: 'list',
          items: [
            '**Link** a hooks folder (`core.hooksPath`): they follow the repository’s updates. **Copy** to `.git/hooks`: a frozen copy.',
            'Each hook can be turned on or off one by one.',
            '**A hook that refuses** a commit or a push: its output is shown, and **Continue without hooks** runs the operation again without the hooks that can refuse (like `--no-verify`); after “Commit and push”, the push follows. Hooks see the PATH of your login shell (`node`, `npx`, `python`, `dotnet`…), like in a terminal, even when Gitsune is started from the Dock or the Finder.',
            '**Global hooks** (Settings › Hooks): for every repository. Once the folder is chosen or created, **New hook** adds one (prefilled, made executable) and the pencil opens the editor: syntax highlighting, suggestions ({key:editorComplete}) for the hook’s arguments (`$1`…), variables, `git` commands and templates (`if`, `while read`…), saving ({key:editorSave}).',
            '**Templates** (global hook editor): a library of common, ready-to-use hooks. .NET: sort the `using` directives of `.cs` files and the items of `.csproj` / `.props` files (fewer conflicts, easier to resolve), check `dotnet format`. Messages: a ticket reference required at the start (`ABC-123`, `AB#123`, `#123`), ticket taken from the branch name, Conventional Commits. Quality: whitespace and conflict markers, files too large, secrets. Push: protected branches, tests before pushing; and changed dependencies after a merge. On a new hook, the template sets the hook and its script; on an existing hook, it is added to the script, in its own section. Sorting goes through the index: only what is staged is sorted. Some are set with `git config` (ticket pattern, maximum size, protected branches, test command), shown under the template.',
            '**Write with AI** (global hook editor): describe what the hook should do, or the change you want; AI writes the script, taking the hook’s arguments into account, and it appears in the editor. Nothing is saved: review it, go back to the previous script if needed, then save ([AI helpers](#assist)).',
            '**Shared sources** (at the top of the Settings › **Hooks** and Settings › **Skills** tabs): a Git repository or a folder, even on a network share, that provides hooks and skills to the team — a common repository, or one repository per type of resource (**Content used** setting: hooks, skills, or both). A dedicated repository can keep its skills (`<name>/SKILL.md`) or its hooks at the root; a source organized like a project is recognized too (`.claude/skills/`, `.github/skills/`, instructions in `.github/instructions/`), and the **Subfolders** option finds skills organized by topic (`dotnet/review/SKILL.md`), each keeping its folder name. Each tab shows the sources of its type, then the user’s own items (global hooks, personal skills). Gitsune keeps an up-to-date copy. Updates are **prompted** by default; when set to “Automatic” (explicit choice), a version is applied, then reported with what it adds; three settings of the source choose what goes through without review: **new skills** (on by default), changed **allowed tools** (`allowed-tools`) and **new executables** (off by default). A version that adds a hook, or anything not accepted, is prompted with the details to review: an **“Update to review”** badge stays in the tab bar until it is applied, and opens those details.',
            '**Global or specific** (Settings › Skills): the **Global** tab installs skills in your user folders, valid in all your repositories without writing anything to them: `~/.claude/skills` (Claude Code), `~/.copilot/skills` (GitHub Copilot in agent mode: VS Code, Visual Studio, Copilot CLI) and `~/.agents/skills` (folder shared by several assistants, also read by Copilot: one of the two is enough for it). The **Specific** tab deploys to chosen repositories (`.claude/skills/`, `.github/skills/`…), shared with the team through a commit: **Deployments** view, or a repository’s [AI assistants](#ai) page. A Git source follows either its **vX.Y.Z tags** or **a branch** (each pushed commit, no tags needed; branches suggested); a repository without tags follows its default branch automatically, and changing the mode or the branch checks right away.',
            '**Global or specific hooks** (Settings › Hooks, same tabs): the **Global** tab sets the global hooks folder, run by Gitsune in all your repositories without writing anything to them, which a source can provide (**Use as global hooks**). The **Specific** tab sets a source’s hooks in chosen repositories (**Deployments** view, or a repository’s [AI assistants](#ai) page): linked to the source copy without committing anything (`core.hooksPath`, they follow its updates), or copied to `.githooks/` and shared through a commit. A source’s hooks go into a repository together; a repository hook replaces the global hook of the same name.',
            '**Deployments per workspace** (home › Workspaces card › **Deployments**, a workspace’s ⋯ menu, the palette, or Settings › Skills › **Specific** › **Choose repositories…**): for a source, check a workspace to deploy its skills, instructions and hooks to **all its repositories**, including those added later; a repository inherits from its workspace, and checking or unchecking an item on it makes an **exception** (`+1 −1` badge, **Back to inherited**), or **excludes** it. Recent repositories outside any workspace each have their own rule. The tree follows the workspace’s folders (collapsible, each sorted alphabetically); the view uses the full width and its columns resize by dragging their separators (double-click: default size). **Overview** shows the same as a repositories × items matrix. The **Plan** column lists what will be added or removed in each repository before **Apply**; shared files optionally go to a new `chore/gitsune-sources-<version>` branch, then await a commit. Unchecking everything for a workspace removes from its repositories what the rule had deployed there (to keep only the global deployment). A rule only removes what a rule deployed, never an item deployed by hand nor a file modified in the repository (left in place, to settle from its [AI assistants](#ai) page).',
            'A repository added later to a workspace covered by a rule (clone, new folder) is never changed on its own: a **badge** on the **Deployments** button counts the repositories with pending changes, and opens the view on a source concerned; review the **Plan**, then **Apply**. On a repository’s [AI assistants](#ai) page, an item placed by a rule shows the layers icon and the workspace it inherits from, with **Open in Deployments**; removing it by hand is not enough, the next **Apply** puts it back, unless the repository has an exception (untick the item or exclude the repository).',
          ],
        },
        {
          type: 'tip',
          text: 'A hook is code run on your machine: only enable the ones whose origin you know.',
        },
      ],
    },
    ai: {
      title: 'AI assistants',
      summary: 'Instructions, skills and prompts read by Claude, Copilot, Codex, Cursor…',
      keywords:
        'ai claude copilot codex cursor gemini windsurf agents.md claude.md skills prompts instructions single source',
      blocks: [
        {
          type: 'p',
          text: 'The **AI assistants** section of the repository settings gathers the files read by coding assistants: `AGENTS.md`, `CLAUDE.md`, `.github/copilot-instructions.md`, `.claude/skills/`…',
        },
        {
          type: 'list',
          items: [
            'Edit them without leaving Gitsune, or create them from templates.',
            'The dropdowns at the top show only one assistant’s files (**Show all** by default) or one type of file (instructions, skills, prompts…); drag the separator between the list and the editor to resize them.',
            '**Single source**: `CLAUDE.md` can import `AGENTS.md`, so the instructions are written once.',
            '**Spell checker and AI**: Markdown files are checked by the spell checker; “Write with AI” writes or edits a skill, instructions, a prompt or an agent ([AI helpers](#assist)).',
            'From a [shared source](#hooks): skills, hooks and instructions deployed locally (excluded from Git) or shared (committed). Instructions form a **managed block**, updated without touching the rest of the file.',
          ],
        },
      ],
    },
    assist: {
      title: 'AI helpers',
      summary:
        'Commit messages, review, explanations, conflicts and hooks written by Claude, ChatGPT, Gemini, Copilot, a local model or an OpenAI compatible endpoint.',
      keywords:
        'ai mcp server agents agent cloud copilot tâches tasks claude --cloud session claude anthropic openai chatgpt gpt gemini google copilot local lm studio ollama jan llama.cpp offline compatible azure mistral openrouter gateway api key model commit message review explain conflict hook skill spell switch',
      blocks: [
        {
          type: 'p',
          text: 'Gitsune can rely on the model of your choice to write and review. Nothing is sent until the provider is set up, nor unless you ask, and only what the request needs. Nothing is ever committed or saved for you: always review the proposal. These features are off by default: the **AI features** switch (Settings › AI) shows them; when off, it hides everything AI-related. An administrator can set them for the whole machine with the `GITSUNE_AI` environment variable: `off` turns off every AI feature (helpers, assistant, MCP server), `local` only allows the local model (no assistant, no online service); Settings › AI shows it.',
        },
        { type: 'h', text: 'Providers (Settings › AI)' },
        {
          type: 'list',
          items: [
            '**Claude** (Anthropic), **ChatGPT** (OpenAI) and **Gemini** (Google): with an API key, billed per use by the provider and stored in the system keychain. Three models each, from fastest to most capable, with their price.',
            '**GitHub Copilot**: through GitHub Copilot CLI, to install, then **Sign in**: Gitsune shows a one-time code, already copied, and opens the GitHub page where to paste it (`copilot login --device-code` in a terminal does the same); a GitHub CLI (`gh`) session works too. The **Sign-in** setting shows the account the CLI will use (`@username`, `gh` session or a `GH_TOKEN`… environment variable), read on the machine without any request; **Switch account** signs in again. Requests count toward the Copilot subscription, personal or business. The model has no tools: it reads and changes nothing on the machine.',
            '**Local model**: a model running on your machine (or your network) with **LM Studio**, **Ollama**, **Jan**, **llama.cpp** or any server compatible with the OpenAI API. Nothing leaves the machine and no key is needed: choose the server (its address is filled in), start it, then pick one of the models it offers (**Test** reloads the list). Slower and less accurate than an online model: Gitsune sends it a shorter diff; set a context window of at least 8,000 tokens in the server.',
            '**OpenAI compatible endpoint**: an online service speaking OpenAI’s “Chat Completions” API (**Azure OpenAI**, **Mistral**, **OpenRouter**, a company gateway…), with your personal key. Enter its address and the key (stored in the system keychain), then **Test**: the list of its models checks both the address and the key; pick one or type its name. The request goes to that address: prices and data retention are those of this provider.',
          ],
        },
        { type: 'h', text: 'MCP server (coding assistants)' },
        {
          type: 'p',
          text: 'Settings › AI › **Gitsune MCP server** (off by default): Claude Code, GitHub Copilot, VS Code or Cursor can then look up the repositories known to Gitsune — recent ones and workspaces, under the names and labels you gave them — with their status, branches and latest commits. Read-only, and only those repositories. The command or file to copy for each assistant is shown under the switch; turning AI features off also stops the server. **Write tools** (second switch, off by default): the assistant can also ask to create a branch, check out, commit, stash, fetch, pull, push or open a repository. Gitsune, which must be open, shows each request (assistant, repository, operation, message): nothing happens without **Allow**; the operation then runs in Gitsune as if you had started it (lock, notifications), and the assistant gets what you saw.',
        },
        { type: 'h', text: 'Cloud agents (Agents button of the toolbar)' },
        {
          type: 'list',
          items: [
            '**GitHub Copilot**: tasks handed to the cloud agent on this repository (state, branch, pull request, sessions with their prompt, model and usage), refreshed every 30 s while a task is running. **New task** hands it one: prompt, base branch, model, custom agent (`.github/agents`), pull request at the end. GitHub API in preview: a fine-grained token with the “Agent tasks” permission may be needed.',
            '**Claude Code**: cloud sessions found in recent commits (`Claude-Session:` line), with their branch, PR and a link to claude.ai — no API lists them, follow their status on claude.ai. **New task** › Claude Code opens a terminal on the repository and runs `claude --cloud`: the session starts from the current branch as it is on GitHub (push it first).',
          ],
        },
        { type: 'h', text: 'What AI can do' },
        {
          type: 'list',
          items: [
            '**Commit message**: the ✦ button of the summary, from the staged diff and the style of recent commits ([Changes and commits](#changes)).',
            '**Review before committing**: the magnifier button of the commit area; remarks (bugs, secrets, debug leftovers…) show in a window, without changing anything.',
            '**Pull request review**: “Review the PR with AI” in the review view; remarks on their line, to take into your review ([Pull requests and issues](#pullRequests)).',
            '**Explain a commit**: the ✦ button of a commit’s details, or right-click in the graph; the explanation stays for the session.',
            '**Explain a branch**: right-click a branch; AI describes its purpose, its changes and its state compared to the main branch, from its commits and its diff since the common ancestor.',
            '**Conflicts**: “Suggest with AI” in the [conflict assistant](#conflicts) adds an **AI** choice to each conflict, with its explanation.',
            '**Hooks**: “Write with AI” in the editor of a [global hook](#hooks).',
            '**Skills**: Settings › Skills for your personal skills (`~/.claude/skills`, `~/.copilot/skills`, `~/.agents/skills`, valid in all repositories), repository settings › [AI assistants](#ai) for a repository’s own. Spell checker, Markdown preview and “Write with AI”.',
          ],
        },
        {
          type: 'tip',
          text: 'A diff that is too long is only partly sent: summarised files (lock files, minified files, beyond the limit) are reported.',
        },
      ],
    },
    assistant: {
      title: 'Assistant (coding agents)',
      summary:
        'A conversation thread with GitHub Copilot CLI or Claude Code, on your machine, in a worktree created for it: tools, plan, permissions and history per repository.',
      keywords:
        'assistant agent agents copilot cli claude code acp thread conversation chat worktree branch permission tool plan skill skills history local task',
      blocks: [
        {
          type: 'p',
          text: '✦ button on the right of the toolbar ({key:assistant}), with AI features turned on (Settings › AI). The agent runs on your machine with its own sign-in: Gitsune gives it no token or key, and the thread history stays on this machine, per repository.',
        },
        { type: 'h', text: 'Supported agents' },
        {
          type: 'list',
          items: [
            '**GitHub Copilot CLI** (`copilot`), driven through the ACP protocol: install it (`npm install -g @github/copilot`), then sign in once with `copilot login`. Requests count against the Copilot subscription.',
            '**Claude Code** (`claude`): install it from claude.com/claude-code, then run `claude` once in a terminal to sign in (Claude subscription or API key).',
            'The panel’s home lists the agents found and their version; **Reload** looks for them again after an installation.',
          ],
        },
        { type: 'h', text: 'A thread' },
        {
          type: 'steps',
          items: [
            'Pick the agent and describe the task; a suggestion on the home fills the input. Enter sends, Shift+Enter adds a line.',
            '**Worktree** (checked by default): Gitsune creates an `assistant/…` branch from HEAD and its worktree next to the repository (`<repository>.worktrees/assistant-…`). The agent works there: your working copy stays untouched. Unchecked, it works directly in the repository.',
            'The thread shows its thinking, its plan, each tool (read, search, command, edit with its diff) and its answer in Markdown.',
            '**Permission requested**: before a command or an edit, the agent waits for your choice (Allow, Always allow, Reject), with the diff. The square button interrupts the current turn.',
            '**Permissions** (list next to the puzzle piece, for the thread shown and the next ones): **Ask every time** (default); **Accept edits**: reads, searches and file edits are granted automatically, but commands, deletions and web access are still asked; **Allow everything**: no more requests, commands included (best kept to a thread in a worktree). A permission granted automatically stays in the thread (“Allowed automatically”); switching mode also answers the pending request it covers.',
            '**Agent’s work**, at the end of a turn: changed files and commits of the worktree. **Review changes** opens the worktree in a tab (or compares the branch with its start), **Commit** opens it with the thread title as a prefilled message (nothing is committed without you), **Create PR** pushes the branch and opens the pull request creation, **Discard** deletes the thread, the worktree and the branch.',
          ],
        },
        {
          type: 'p',
          text: '**Skills**: type `/` in the input (`/setup-extension Payments`) — name, scope and description, ↑ ↓ then Enter — or use the puzzle-piece button to attach a skill to the request — repository or personal skills (Claude, Copilot, Agents), deployed by Gitsune or by hand. The agent reads its `SKILL.md` before starting, whichever agent you chose.',
        },
        {
          type: 'p',
          text: '**History**: the clock button lists the repository’s threads. A thread resumes the agent’s session with the next message, even after Gitsune restarts. **Delete the thread** erases its history; the offered checkbox also removes its worktree, and its branch if the agent committed nothing.',
        },
        {
          type: 'tip',
          text: 'The agent acts on your machine with your rights: read every permission request, commands above all. The worktree limits what it touches in the repository, not on the rest of the machine. Passwords, tokens and keys found in your messages are masked before sending (“Secrets masked” badge) and never written to the history. Without a worktree, the repository is held while the agent works (“Assistant’s work”): your operations wait for the end of the turn, except those the agent itself asks for through the MCP server, after your approval.',
        },
      ],
    },
    files: {
      title: 'Files and LFS',
      summary: '.gitignore, .gitattributes and large files with Git LFS.',
      keywords: 'gitignore ignore gitattributes eol line endings lfs large files binaries pointer',
      blocks: [
        {
          type: 'list',
          items: [
            '**.gitignore**: editor with templates and a preview of the matching files, filling the window; the handle between them sets how they share it (also for .gitattributes, double-click: default size). Right-click a changed file: ignore it, its extension or its folder.',
            '**.gitattributes**: line endings, binary files, diff, filters; guided editor in the repository settings.',
            '**Git LFS**: large binary files are stored apart, the repository only keeps a pointer. The **LFS** section manages tracked patterns, filter installation, content download and conversion of files already committed.',
          ],
        },
        {
          type: 'code',
          title: '.gitattributes',
          code: '*.psd filter=lfs diff=lfs merge=lfs -text\n*.sh text eol=lf',
        },
        {
          type: 'tip',
          text: 'LFS uses the Git bundled with the installers (or `git-lfs` installed on the system). Without it, patterns stay editable but transfers are disabled.',
        },
      ],
    },
    tools: {
      title: 'Links, terminals and commands',
      summary:
        'Hosts’ “Open with…” buttons, copied URL, terminals, package.json scripts, script files and custom commands.',
      keywords:
        'clone link open with jump list taskbar dock macos start menu right-click x-github-client git-client clipboard url terminal administrator command folder deep links gitsune baku blame history message terminals powershell pwsh visual studio developer vswhere command prompt cmd git bash wsl iterm scripts package.json npm pnpm yarn bun script files ps1 cmd bat sh mjs node python subfolders monorepo custom commands run hide administrator elevation elevated sudo uac',
      blocks: [
        {
          type: 'list',
          items: [
            '**Clone links**: the hosts’ “Open with…” buttons (GitHub Desktop, Azure DevOps…) open the clone dialog prefilled. Turn them on in Settings › Git.',
            '**Clipboard**: a copied repository URL (link, repository page, `git clone` command) is picked up when the clone dialog opens.',
            '**`gitsune://` links**: the other applications of the suite (Baku) open Gitsune at a precise place: a repository, a file’s history, a commit, the blame of a line, a branch, or a prefilled commit message. The repository must exist on this machine (absolute path) and the parameters are checked; a repository Gitsune does not know yet (no tab, not in the recent list nor in a workspace) only opens after confirmation, and an unknown network folder is refused; checking out or creating a branch asks for confirmation, and a prefilled message is never committed automatically. This protocol stays associated even when clone links are disabled.',
            '**Jump List** (Windows): right-click Gitsune’s icon in the taskbar or Start menu: pinned and recent repositories, workspaces (shown and expanded on the home page), and the Open repository, Clone, Create repository and My work tasks. Whether Gitsune is open or not, the entry takes you straight there. An entry removed from the list (“Remove from this list”) stays out of it: turning the setting off and on again (Settings › Appearance) brings it back. **On macOS**, the same entries are in the **Dock** menu (right-click the icon) while Gitsune is open (“Dock menu” setting).',
          ],
        },
        { type: 'h', text: 'Terminals' },
        {
          type: 'list',
          items: [
            '**Terminal** in the repository: {key:terminal}, or the toolbar button. Its arrow (or a right-click) offers the other installed terminals: PowerShell 7, Windows PowerShell, Command Prompt, Git Bash, WSL and, for each Visual Studio found (vswhere), **Developer PowerShell** and the Developer Command Prompt; iTerm on macOS, the installed terminals on Linux; and opening as administrator on Windows.',
            '**Settings › Terminal**: the terminal opened by the button and the shortcut, for instance Developer PowerShell for a project that builds C++ or Rust with MSVC and CMake.',
          ],
        },
        {
          type: 'p',
          text: 'For a terminal that is not detected, keep “Default terminal” and enter its command (Settings › Terminal); `{path}` is replaced by the repository folder:',
        },
        { type: 'code', title: 'Terminal command', code: 'wezterm start --cwd {path}' },
        { type: 'h', text: 'Scripts and commands' },
        {
          type: 'list',
          items: [
            'The toolbar’s **Commands** button (▶) lists the scripts of the repository’s `package.json` files, its script files and your custom commands; the palette ({key:palette}) offers them too. Each one runs in a new terminal that stays open: in the folder of its `package.json` or file, otherwise in the repository folder.',
            '**package.json scripts**: started with the project’s package manager (npm, pnpm, Yarn or Bun, from `packageManager` or the lock file). They come from the repository: the first run of a script asks for a system confirmation showing its command, and again if it changes. Repository settings › Commands: the terminal they run in (Developer PowerShell…).',
            '**Script files**: `.ps1` (PowerShell), `.cmd` and `.bat` (Windows), `.sh` (bash), `.mjs`, `.cjs` and `.js` (Node) and `.py` (Python), started by their interpreter; `.js` and `.py` files only at the root or in a `scripts`, `tools`, `bin` or `ci` folder, leaving out configuration files (`*.config.mjs`), tests and templates. The first run shows the beginning of the file in a system confirmation, and again if it changes. PowerShell’s execution policy applies: Gitsune does not bypass it.',
            '**Where a script runs** (repository settings › Commands, list of each script): **Automatic** picks the shell that fits its type (PowerShell, 7 if installed, for a `.ps1`; cmd for a `.cmd` or a `.bat`), otherwise the repository’s script profile; from the Developer PowerShell of a Visual Studio installation, a `.cmd` goes to its Developer Command Prompt. Pick another profile for a script that needs it, for instance Visual Studio’s **Developer PowerShell**; it shows next to the script in the Commands menu.',
            '**Subfolders** (repository settings › Commands, off by default): `package.json` files and script files are also searched in subfolders, up to 6 levels deep, skipping files ignored by `.gitignore`, `node_modules`, hidden folders and submodules. Handy for a monorepo: several `package.json` files become one submenu per folder.',
            '**Custom commands**: a multi-line script (environment variables, cleanup, build…), for all repositories (Settings › Terminal) or a single one (repository settings › Commands), run by the chosen terminal’s shell: PowerShell, Command Prompt or `sh`. Every new or changed script is confirmed in a system window: Gitsune only runs what you approved.',
            '**Hide or elevate** (repository settings › Commands, and Settings › Terminal for commands of all repositories): next to each script found and each command, the **eye** removes it from the Commands menu and the palette (it stays in the list, dimmed, to show it again) and the **shield** runs it **as administrator**: User Account Control prompt on Windows, `sudo` on macOS and Linux (your password is asked in the terminal). In the menu, a shield marks these entries. Switching a custom command to administrator has it confirmed again in a system window.',
          ],
        },
        {
          type: 'code',
          title: 'Custom command (PowerShell)',
          code: '$env:CMAKE = "C:\\Program Files\\Microsoft Visual Studio\\18\\Professional\\Common7\\IDE\\CommonExtensions\\Microsoft\\CMake\\CMake\\bin\\cmake.exe"\n$env:LIBCLANG_PATH = "C:\\Program Files\\LLVM\\bin"\ncargo clean -p whisper-rs-sys --release\nnpm run app:build',
        },
        {
          type: 'code',
          title: 'gitsune:// links (encoded parameters)',
          code: 'gitsune://open?repo=<repo>\ngitsune://history?repo=<repo>&path=<file>\ngitsune://commit?repo=<repo>&sha=<commit>\ngitsune://blame?repo=<repo>&path=<file>&line=<line>\ngitsune://branch?repo=<repo>&name=<branch>&create=1\ngitsune://commit-message?repo=<repo>&message=<message>\ngitsune://workspace?path=<folder>\ngitsune://command?id=open-folder|clone|init|my-work',
        },
      ],
    },
    settings: {
      title: 'Application settings',
      summary: 'Themes, language, density, spelling, notifications, moving to another machine.',
      keywords:
        'settings theme dark light high contrast accessibility zoom interface size scale text size accent density font language spelling ai claude api key notifications log gravatar avatars animations common rules workspace transfer export import backup new machine migrate light display slow stutter lag remote desktop rdp virtual machine graphics card gpu',
      blocks: [
        {
          type: 'p',
          text: 'Settings: {key:settings}, or the gear of the tab bar.',
        },
        {
          type: 'list',
          items: [
            '**Appearance**: language, dark and light themes (Gitsune, Darcula, One Dark, Nord, Solarized, GitHub…), two **high contrast** themes for accessibility (very readable text, strong borders and keyboard focus), used automatically when the system asks for high contrast (**System high contrast** setting); with a Windows contrast theme, Gitsune uses its colors (background, text, selection) while keeping those of diffs, syntax and branches, accent color (the icon’s in the Gitsune themes, the theme’s elsewhere, fixed in high contrast), **interface size** (in %, or **System**: the text size set in Windows or GNOME; {key:zoomIn}, {key:zoomReset} for 100%), density, code font, file icons, animations, **details panel** on the right or at the bottom (with the diff, like Fork). **Light display**: no blur, large shadows or animations, to stay smooth when everything is drawn by the processor; **Automatic** turns it on without a graphics card (virtual machine, Windows server) or in a Remote Desktop session, **On** and **Off** force it; the setting’s description says what was detected.',
            '**Labels**: create, rename and color the labels that sort your repositories (home, quick open, tabs). Labels, tab names and recent repositories are saved in a configuration file and in each repository (`.git/gitsune`): they follow a moved folder and survive a reinstall.',
            '**Spelling**: languages checked in commit messages, personal dictionary.',
            '**AI**: **AI features** switch (hide everything), provider (Claude, ChatGPT, Gemini, GitHub Copilot, local model or OpenAI compatible endpoint), model and API key (or address of the local server or of the endpoint), stored in the system keychain ([AI helpers](#assist)).',
            '**Skills**: your personal skills, read by Claude Code and GitHub Copilot in every repository; those from a shared source are read-only.',
            '**Git**: identity, pull, automatic fetch, cloning, links, workspaces; terminal and commands for all repositories under **Terminal**. A new terminal command, custom command or merge tool is confirmed in a system window (Gitsune only starts programs allowed this way). “Open file” never runs a program or script from the repository: Gitsune offers to show it in its folder. **Git engine**: transfers (clone, fetch, pull) can go through the external Git, system or bundled, faster on a large repository (deltas resolved on every core, parallel checkout); everything else stays with the embedded engine.',
            '**Common rules**: protected and hidden branches, message convention… for all repositories or those of a workspace ([Repository settings](#repoSettings)).',
            '**Links and issues**: clickable references to Jira, Linear…, and an optional Jira connector (title, status, assignee of tickets) ([Pull requests and issues](#pullRequests)).',
            '**Transfer**: to move to another machine, **Export…** saves a file with the checked parts (preferences, accounts, workspace, repository settings, hooks and sources), without any secret: tokens, passphrases and API keys stay in the keychain. On the other machine, **Choose a file…** shows its content and the **folders** to match (home folder, workspaces…), which you can edit; the import adds accounts, repositories, labels and workspaces to the existing ones, replaces preferences and settings, then offers to **clone again** the missing repositories, which get back their settings and tabs. The merge tool and terminal command stay behind from one system to another; then enter the tokens of the added accounts. Whatever runs code (global hooks, shared sources, terminal, merge tool, signing program, the address of a remote local AI) is listed under **Check before importing** and waits for your confirmation; imported sources offer their updates without applying them automatically. Credentials included in a remote address (`https://me:token@…`) are never exported.',
            '**About**: version and **updates**, application log, shortcuts, and the “Show what’s new after an update” option.',
          ],
        },
        {
          type: 'tip',
          text: 'The **bell** of the tab bar keeps the notification history (errors included, with the repository concerned).',
        },
      ],
    },
    shortcuts: {
      title: 'Keyboard shortcuts',
      summary: 'Every key, adapted to your system.',
      keywords: 'keyboard keys shortcut ctrl cmd f1',
      blocks: [
        {
          type: 'p',
          text: 'On macOS, Ctrl becomes ⌘. Shortcuts are also listed in Settings › About.',
        },
        { type: 'shortcuts' },
      ],
    },
    releases: {
      title: 'Release notes',
      summary: 'The changes of each Gitsune version.',
      keywords:
        'release notes what’s new changelog update fixes install download bestiaire signature pre-release',
      blocks: [
        {
          type: 'p',
          text: 'After an update, Gitsune opens these notes once. **Close** keeps them for the next update; **Close and don’t show again** turns them off: turn them back on in Settings › About, “Show what’s new after an update”.',
        },
        {
          type: 'p',
          text: '**Updates**: at startup and then every 6 hours, Gitsune checks whether a newer version is published in the repository’s **GitHub releases**, with a package for your system (each system is built separately: the version is offered as soon as its own is published); a “Version x.y.z” badge then appears in the tab bar. It opens the notes of the versions it brings, in your language, and **Download**: you keep working, and the version is kept only if its signature is Gitsune’s. **Restart and install** then puts it in place and restarts Gitsune (a Linux `.deb` or `.rpm` package asks for the administrator password). **Skip this version** stops offering it. Manual check, automatic check and pre-releases: Settings › About. An installed pre-release (`0.5.0-beta.1`) always receives the following ones of the same version, then the final version.',
        },
        { type: 'releases' },
      ],
    },
  },
  releases: {
    installed: 'Installed',
    isNew: 'New',
    note: '',
    untranslated: '',
    empty: 'No release notes yet.',
    sections: {
      '✨': 'New features',
      '🐛': 'Bug fixes',
      '⚡': 'Performance',
      '♻️': 'Refactoring',
      '📚': 'Documentation',
      '📦': 'Build and dependencies',
    },
  },
  whatsNew: {
    title: 'What’s new in Gitsune {version}',
    hint: 'These notes stay in help ({key:help}), “Release notes”.',
    close: 'Close',
    closeForever: 'Close and don’t show again',
    closeTitle: 'The notes of the next version will show after it is installed',
    closeForeverTitle:
      'Stop showing what’s new after updates (can be turned back on in Settings › About)',
  },
};
