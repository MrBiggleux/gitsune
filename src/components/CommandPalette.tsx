import { AnimatePresence, motion } from 'motion/react';
import {
  GitCompareArrows,
  Archive,
  FileText,
  FolderTree,
  ListRestart,
  Eraser,
  ArrowDownToLine,
  ChartColumnBig,
  CircleHelp,
  ScrollText,
  ArrowUpFromLine,
  CircleDot,
  KanbanSquare,
  Plus,
  Download,
  SlidersHorizontal,
  FolderGit2,
  FolderOpen,
  FolderPlus,
  GitBranch,
  GitBranchPlus,
  GitPullRequest,
  Wrench,
  HardDrive,
  House,
  Languages,
  Moon,
  RefreshCw,
  Search,
  Settings,
  Sun,
  Tag,
  UserRound,
  Workflow,
  ListFilter,
  GitCommitVertical,
  PanelLeft,
  PanelRight,
  Bot,
  KeyRound,
  ShieldAlert,
  SquareTerminal,
  Play,
  Zap,
  BriefcaseBusiness,
  PackageOpen,
  Sparkles,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useThemeKind } from '../hooks/useTheme';
import { LANGUAGES, languageInfo, useT, type MessageKey } from '../i18n';
import { git } from '../lib/actions';
import { ProviderMark } from './dialogs/common';
import { hostedRemotes, openOnHost, openOnHostLabel } from './repo/openOnHost';
import { issueFeatures, supportsIssues } from '../lib/issues';
import { openRepo, openRepoFolder, openTerminal } from '../lib/open';
import {
  profileLabel,
  runCustomCommand,
  runPackageScript,
  runScriptFile,
  SCRIPT_RUNNERS,
  shortCommand,
  visibleScripts,
} from '../lib/run';
import { useRun, visibleCommandsFor } from '../store/run';
import { profileIcon, scriptFileIcon } from './repo/runMenus';
import { isWindows } from '../lib/platform';
import { openCompare } from './repo/compareMenu';
import type { RefInfo } from '../lib/types';
import { repoName, sortRecent, useRecent } from '../store/recent';
import { useWorkspaces, workspaceRepos } from '../store/workspaces';
import { ALL_BRANCHES, scopeOf } from '../store/graphScope';
import { requestTogglePanel } from '../store/layout';
import { useIssues } from '../store/issues';
import { useAccounts } from '../store/accounts';
import { openOrgPulls } from '../store/orgPulls';
import { openDeployments } from '../store/deployments';
import { openMyWork } from '../store/myWork';
import { useRepos } from '../store/repos';
import { notify } from '../store/toasts';
import { AccountAvatar } from './dialogs/common';
import { useSettings } from '../store/settings';
import { useAssistantAllowed } from '../store/aiPolicy';
import { useTabs } from '../store/tabs';
import { useUi } from '../store/ui';
import { Kbd } from './ui';
import { formatShortcut, shortcutText } from '../lib/shortcuts';
import { useHelp } from '../store/help';
import { useRepair } from '../store/repair';
import { mainRemote } from '../lib/mainRemote';

type Section = 'actions' | 'branches' | 'tabs' | 'recent' | 'workspaces' | 'accounts';

interface Command {
  id: string;
  section: Section;
  label: string;
  hint?: string;
  icon: ReactNode;
  shortcut?: string;
  run: () => void;
}

/**
 * Score de correspondance floue : les lettres de la requête doivent apparaître dans l'ordre ;
 * les suites contiguës et les débuts de mot comptent plus. `-1` : pas de correspondance.
 */
function fuzzyScore(query: string, text: string): number {
  if (!query) return 0;
  const q = query.toLowerCase();
  const t = text.toLowerCase();
  const direct = t.indexOf(q);
  if (direct >= 0) return 1000 - direct + (direct === 0 ? 200 : 0);
  let score = 0;
  let last = -2;
  let ti = 0;
  for (const ch of q) {
    const index = t.indexOf(ch, ti);
    if (index < 0) return -1;
    score += index === last + 1 ? 12 : 1;
    if (index === 0 || /[\s/_.-]/.test(t[index - 1])) score += 8;
    last = index;
    ti = index + 1;
  }
  return score;
}

/** Palette de commandes (Ctrl+K) : actions, branches du dépôt actif, dépôts récents, onglets. */
export function CommandPalette() {
  const open = useUi((s) => s.palette);
  const setPalette = useUi((s) => s.setPalette);
  // Une clé par ouverture : rouvrir pendant l'animation de sortie repart d'une palette vide
  // (sinon AnimatePresence ranime l'instance qui sort, avec sa saisie).
  const [serial, setSerial] = useState(0);
  const [wasOpen, setWasOpen] = useState(open);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) setSerial(serial + 1);
  }
  return (
    <AnimatePresence>
      {open && <Palette key={serial} onClose={() => setPalette(false)} />}
    </AnimatePresence>
  );
}

function Palette({ onClose }: { onClose: () => void }) {
  const t = useT();
  const [query, setQuery] = useState('');
  const [index, setIndex] = useState(0);
  const listRef = useRef<HTMLDivElement>(null);
  const commands = useCommands(onClose);

  const results = useMemo(() => {
    const q = query.trim();
    if (!q) {
      // Sans requête : actions, puis quelques branches et dépôts.
      const bySection = new Map<string, number>();
      return commands.filter((c) => {
        const n = (bySection.get(c.section) ?? 0) + 1;
        bySection.set(c.section, n);
        return c.section === 'actions' || n <= 6;
      });
    }
    return commands
      .map((c) => ({ c, score: fuzzyScore(q, `${c.label} ${c.hint ?? ''}`) }))
      .filter((r) => r.score >= 0)
      .sort((a, b) => b.score - a.score)
      .slice(0, 60)
      .map((r) => r.c);
  }, [commands, query]);

  const active = Math.min(index, Math.max(0, results.length - 1));

  useEffect(() => {
    listRef.current
      ?.querySelector<HTMLElement>(`[data-index="${active}"]`)
      ?.scrollIntoView({ block: 'nearest' });
  }, [active]);

  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setIndex((active + 1) % Math.max(1, results.length));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setIndex((active - 1 + results.length) % Math.max(1, results.length));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      results[active]?.run();
    } else if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      onClose();
    }
  };

  return (
    <motion.div
      className="palette-backdrop"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.12 }}
      onMouseDown={(e) => e.target === e.currentTarget && onClose()}
    >
      <motion.div
        className="palette"
        role="dialog"
        aria-label={t('dialogs.palette.label')}
        initial={{ opacity: 0, y: -12, scale: 0.98 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        exit={{ opacity: 0, y: -8, scale: 0.98 }}
        transition={{ type: 'spring', stiffness: 500, damping: 36 }}
      >
        <div className="palette-search">
          <Search size={17} />
          <input
            autoFocus
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setIndex(0);
            }}
            onKeyDown={onKey}
            placeholder={t('dialogs.palette.placeholder')}
            spellCheck={false}
          />
          <Kbd>{t('dialogs.palette.escape')}</Kbd>
        </div>
        <div className="palette-list" ref={listRef} role="listbox">
          {results.length === 0 && (
            <div className="palette-empty">{t('dialogs.palette.empty')}</div>
          )}
          {results.map((c, i) => {
            // Titre de section au changement de section ; avec une requête, les résultats sont
            // triés par pertinence : pas de titres.
            const showHeader = !query.trim() && c.section !== results[i - 1]?.section;
            return (
              <div key={c.id}>
                {showHeader && (
                  <div className="palette-section">
                    {t(`dialogs.palette.sections.${c.section}`)}
                  </div>
                )}
                <button
                  type="button"
                  role="option"
                  aria-selected={i === active}
                  data-index={i}
                  className={`palette-item${i === active ? ' active' : ''}`}
                  onMouseMove={() => i !== active && setIndex(i)}
                  onClick={() => c.run()}
                >
                  {/* Astuce React : un seul surlignage partagé (`layoutId`) glisse d'une ligne à l'autre. */}
                  {i === active && (
                    <motion.span
                      layoutId="palette-active"
                      className="palette-active"
                      transition={{ type: 'spring', stiffness: 700, damping: 45 }}
                    />
                  )}
                  <span className="palette-icon">{c.icon}</span>
                  <span className="palette-label ellipsis">{c.label}</span>
                  {c.hint && <span className="palette-hint ellipsis">{c.hint}</span>}
                  {c.shortcut && <span className="palette-shortcut">{c.shortcut}</span>}
                </button>
              </div>
            );
          })}
        </div>
        <div className="palette-footer faint">
          <span>
            <Kbd>↑</Kbd> <Kbd>↓</Kbd> {t('dialogs.palette.navigate')}
          </span>
          <span>
            <Kbd>{t('dialogs.palette.enter')}</Kbd> {t('dialogs.palette.validate')}
          </span>
        </div>
      </motion.div>
    </motion.div>
  );
}

/** Commandes disponibles selon le contexte (onglet actif, dépôts récents…). */
function useCommands(close: () => void): Command[] {
  const { tabs, activeId, aliases } = useTabs();
  const activePath = tabs.find((t) => t.id === activeId)?.path ?? null;
  const repo = useRepos((s) => (activePath ? s.repos[activePath] : undefined));
  const recent = useRecent((s) => s.repos);
  const accounts = useAccounts((s) => s.accounts);
  const accountsLoaded = useAccounts((s) => s.loaded);
  useEffect(() => {
    if (!accountsLoaded) void useAccounts.getState().load();
  }, [accountsLoaded]);
  const scans = useWorkspaces((s) => s.scans);
  const wsRepos = useMemo(() => workspaceRepos({ scans }), [scans]);
  const kind = useThemeKind();
  const t = useT();
  const language = useSettings((s) => s.language);
  const aiEnabled = useSettings((s) => s.aiEnabled);
  const assistantOk = useAssistantAllowed();
  // Terminaux, scripts et commandes du dépôt actif : relus à l'ouverture de la palette.
  const profiles = useRun((s) => s.profiles);
  const runCommands = useRun((s) => s.commands);
  const scripts = useRun((s) => (activePath ? s.scripts[activePath] : undefined));
  // Scripts masqués du dépôt : la liste se recalcule quand ils changent.
  const scriptOptions = useSettings((s) => (activePath ? s.scriptOptions[activePath] : undefined));
  useEffect(() => {
    const run = useRun.getState();
    void run.loadProfiles().catch(() => undefined);
    void run.loadCommands().catch(() => undefined);
    if (activePath) void run.loadScripts(activePath);
  }, [activePath]);

  return useMemo(() => {
    const ui = useUi.getState();
    const act = (fn: () => void) => () => {
      close();
      fn();
    };
    const list: Command[] = [];
    const add = (c: Omit<Command, 'section'>, section: Section = 'actions') =>
      list.push({ ...c, section });
    const label = (key: MessageKey) => t(key);

    if (activePath && repo?.info) {
      const p = activePath;
      const head = repo.info.head;
      add({
        id: 'fetch',
        label: label('dialogs.palette.fetch'),
        icon: <RefreshCw size={15} />,
        run: act(() => void git.fetch(p)),
      });
      add({
        id: 'check-repo',
        label: label('dialogs.palette.checkRepo'),
        icon: <Wrench size={15} />,
        run: act(() => void useRepair.getState().check(p, true)),
      });
      hostedRemotes(repo.info).forEach((remote, _, all) =>
        add({
          id: `open-on-host-${remote.name}`,
          label: openOnHostLabel(remote, all.length > 1, t),
          icon: <ProviderMark provider={remote.hosted.provider} size={15} title={null} />,
          run: act(() => openOnHost(remote)),
        }),
      );
      add({
        id: 'pull',
        label: label('dialogs.palette.pull'),
        hint: head.upstream ?? undefined,
        icon: <ArrowDownToLine size={15} />,
        run: act(() => void git.pull(p)),
      });
      add({
        id: 'push',
        label: label('dialogs.palette.push'),
        hint: head.branch ?? undefined,
        icon: <ArrowUpFromLine size={15} />,
        run: act(() => void git.push(p)),
      });
      add({
        id: 'branch',
        label: label('dialogs.palette.branch'),
        icon: <GitBranchPlus size={15} />,
        run: act(() =>
          ui.open({
            kind: 'branch',
            path: p,
            from: head.commit ?? 'HEAD',
            fromLabel: head.branch ?? head.commit?.slice(0, 7) ?? 'HEAD',
          }),
        ),
      });
      add({
        id: 'compare',
        label: label('compare.open'),
        hint: head.branch ?? undefined,
        icon: <GitCompareArrows size={15} />,
        run: act(() => openCompare(p, head.branch ?? 'HEAD', '')),
      });
      add({
        id: 'readme',
        label: label('readme.palette'),
        icon: <FileText size={15} />,
        run: act(() => useRepos.getState().setView(p, { kind: 'readme', file: null })),
      });
      add({
        id: 'interactive-rebase',
        label: label('rebase.palette'),
        icon: <ListRestart size={15} />,
        run: act(() => ui.open({ kind: 'interactive-rebase', path: p, from: null })),
      });
      add({
        id: 'explorer',
        label: label('explorer.palette'),
        icon: <FolderTree size={15} />,
        run: act(() => useRepos.getState().setView(p, { kind: 'explorer', rev: null, file: null })),
      });
      add({
        id: 'prune-branches',
        label: label('dialogs.prune.menu'),
        icon: <Eraser size={15} />,
        run: act(() => ui.open({ kind: 'prune-branches', path: p })),
      });
      add({
        id: 'stash',
        label: label('dialogs.palette.stash'),
        icon: <Archive size={15} />,
        run: act(() => ui.open({ kind: 'stash', path: p })),
      });
      if (head.commit) {
        add({
          id: 'tag',
          label: label('dialogs.palette.tag'),
          icon: <Tag size={15} />,
          run: act(() => ui.open({ kind: 'tag', path: p, target: head.commit! })),
        });
      }
      add({
        id: 'flow',
        label: label('dialogs.palette.flow'),
        icon: <Workflow size={15} />,
        run: act(() => ui.open({ kind: 'repo-settings', path: p, section: 'flow' })),
      });
      add({
        id: 'repo-settings',
        label: label('identity.repoSettingsEllipsis'),
        icon: <SlidersHorizontal size={15} />,
        run: act(() => ui.open({ kind: 'repo-settings', path: p })),
      });
      add({
        id: 'repo-ai',
        label: label('ai.palette'),
        icon: <Bot size={15} />,
        run: act(() => ui.open({ kind: 'repo-settings', path: p, section: 'ai' })),
      });
      add({
        id: 'lfs',
        label: label('dialogs.palette.lfs'),
        icon: <HardDrive size={15} />,
        run: act(() => ui.open({ kind: 'repo-settings', path: p, section: 'lfs' })),
      });
      add({
        id: 'terminal',
        label: label('dialogs.palette.terminal'),
        icon: <SquareTerminal size={15} />,
        shortcut: formatShortcut({ mod: true, shift: true, key: 'T' }, t),
        run: act(() => void openTerminal(p)),
      });
      if (isWindows)
        add({
          id: 'terminal-admin',
          label: label('dialogs.palette.terminalAdmin'),
          icon: <ShieldAlert size={15} />,
          run: act(() => void openTerminal(p, true)),
        });
      for (const profile of profiles ?? [])
        add({
          id: `terminal:${profile.id}`,
          label: t('dialogs.palette.terminalIn', { terminal: profileLabel(profile, t) }),
          icon: profileIcon(profile),
          run: act(() => void openTerminal(p, false, profile.id)),
        });
      const shown = scripts && visibleScripts(scripts, scriptOptions);
      for (const package_ of shown?.packages ?? [])
        for (const script of package_.scripts)
          add({
            id: `script:${package_.dir}:${script.name}`,
            label: t('dialogs.palette.runScript', {
              name: package_.dir ? `${package_.dir} › ${script.name}` : script.name,
            }),
            hint: shortCommand(script.command, 48),
            icon: <Play size={15} />,
            run: act(() => void runPackageScript(p, package_.dir, script.name)),
          });
      for (const file of shown?.files ?? [])
        add({
          id: `script-file:${file.path}`,
          label: t('dialogs.palette.runScript', { name: file.path }),
          hint: SCRIPT_RUNNERS[file.kind],
          icon: scriptFileIcon(file.kind),
          run: act(() => void runScriptFile(p, file.path, file.kind)),
        });
      for (const command of visibleCommandsFor(runCommands, p))
        add({
          id: `command:${command.id}`,
          label: t('dialogs.palette.runCommand', { name: command.name }),
          icon: <Zap size={15} />,
          run: act(() => void runCustomCommand(p, command)),
        });
      add({
        id: 'prs',
        label: label('dialogs.palette.prs'),
        icon: <GitPullRequest size={15} />,
        run: act(() => useRepos.getState().setView(p, { kind: 'prs' })),
      });
      // Sécurité : alertes GitHub Advanced Security, et fichiers SARIF pour tout dépôt.
      add({
        id: 'security',
        label: label('security.palette'),
        icon: <ShieldAlert size={15} />,
        run: act(() => useRepos.getState().setView(p, { kind: 'security' })),
      });
      // Issues du remote principal, comme le moteur (`issue_target`).
      const mainHost = mainRemote(repo.info.remotes)?.hosted;
      const issueHost = supportsIssues(mainHost?.provider) ? mainHost : null;
      if (issueHost) {
        const openIssues = (tab: 'issues' | 'projects') => () => {
          useIssues.getState().patch(p, { tab });
          useRepos.getState().setView(p, { kind: 'issues' });
        };
        add({
          id: 'issues',
          label: label('issues.palette'),
          icon: <CircleDot size={15} />,
          run: act(openIssues('issues')),
        });
        // Bitbucket n'a pas de tableaux.
        if (issueFeatures(issueHost.provider).boards) {
          add({
            id: 'projects',
            label: label('issues.paletteProjects'),
            icon: <KanbanSquare size={15} />,
            run: act(openIssues('projects')),
          });
        }
        add({
          id: 'new-issue',
          label: label('issues.paletteNew'),
          icon: <Plus size={15} />,
          run: act(() => ui.open({ kind: 'new-issue', path: p })),
        });
      }
      add({
        id: 'stats',
        label: label('stats.title'),
        icon: <ChartColumnBig size={15} />,
        run: act(() => useRepos.getState().setView(p, { kind: 'stats' })),
      });
      add({
        id: 'go-to-changes',
        label: label('repo.view.goToChanges'),
        icon: <GitCommitVertical size={15} />,
        shortcut: formatShortcut({ mod: true, shift: true, key: 'M' }, t),
        run: act(() => requestTogglePanel('changes')),
      });
      add({
        id: 'toggle-branches',
        label: label('repo.view.toggleBranches'),
        icon: <PanelLeft size={15} />,
        shortcut: formatShortcut({ mod: true, key: 'B' }, t),
        run: act(() => requestTogglePanel('sidebar')),
      });
      add({
        id: 'toggle-details',
        label: label('repo.view.toggleDetails'),
        icon: <PanelRight size={15} />,
        shortcut: formatShortcut({ mod: true, alt: true, key: 'B' }, t),
        run: act(() => requestTogglePanel('details')),
      });
      if (assistantOk)
        add({
          id: 'toggle-assistant',
          label: label('assistant.toggle'),
          icon: <Sparkles size={15} />,
          shortcut: formatShortcut({ mod: true, shift: true, key: 'A' }, t),
          run: act(() => requestTogglePanel('assistant')),
        });
      // Portée du graphe : bascule entre la branche courante seule et toutes les branches.
      const scoped = scopeOf(p).kind !== 'all';
      add({
        id: 'graph-scope',
        label: label(scoped ? 'repo.graph.scopeToggleAll' : 'repo.graph.scopeToggleCurrent'),
        icon: <ListFilter size={15} />,
        run: act(
          () =>
            void useRepos.getState().setGraphScope(p, scoped ? ALL_BRANCHES : { kind: 'current' }),
        ),
      });
    }

    if (tabs.length > 1)
      add({
        id: 'fetch-tabs',
        label: label('dialogs.palette.fetchTabs'),
        icon: <RefreshCw size={15} />,
        run: act(() => void git.fetchTabs(tabs.map((tab) => tab.path))),
      });
    add({
      id: 'open',
      label: label('dialogs.palette.open'),
      icon: <FolderOpen size={15} />,
      shortcut: formatShortcut({ mod: true, key: 'O' }, t),
      run: act(() => void openRepoFolder()),
    });
    add({
      id: 'clone',
      label: label('dialogs.palette.clone'),
      icon: <Download size={15} />,
      shortcut: formatShortcut({ mod: true, shift: true, key: 'O' }, t),
      run: act(() => ui.open({ kind: 'clone' })),
    });
    add({
      id: 'init',
      label: label('dialogs.palette.init'),
      icon: <FolderPlus size={15} />,
      run: act(() => ui.open({ kind: 'init' })),
    });
    add({
      id: 'accounts',
      label: label('dialogs.palette.accounts'),
      icon: <UserRound size={15} />,
      run: act(() => ui.open({ kind: 'accounts' })),
    });
    add({
      id: 'ssh-keys',
      label: label('dialogs.palette.sshKeys'),
      icon: <KeyRound size={15} />,
      run: act(() => ui.open({ kind: 'settings', section: 'ssh' })),
    });
    if (accounts.length)
      add({
        id: 'accounts-refresh',
        label: label('dialogs.palette.refreshAccounts'),
        icon: <RefreshCw size={15} />,
        run: act(() => {
          void (async () => {
            const { accounts: all, refreshInfo } = useAccounts.getState();
            const results = await Promise.all(all.map((a) => refreshInfo(a.id).catch(() => null)));
            const failed = results.filter((r) => !r?.ok).length;
            if (failed) notify.error(t('dialogs.accounts.refreshSomeFailed', { count: failed }));
            else notify.success(t('dialogs.accounts.refreshedAll'));
          })();
        }),
      });
    add({
      id: 'settings',
      label: label('dialogs.palette.settings'),
      icon: <Settings size={15} />,
      shortcut: formatShortcut({ mod: true, key: ',' }, t),
      run: act(() => ui.open({ kind: 'settings' })),
    });
    add({
      id: 'help',
      label: label('dialogs.palette.help'),
      icon: <CircleHelp size={15} />,
      shortcut: shortcutText('help', t),
      run: act(() => useHelp.getState().show()),
    });
    add({
      id: 'release-notes',
      label: label('dialogs.palette.releaseNotes'),
      icon: <ScrollText size={15} />,
      run: act(() => useHelp.getState().show('releases')),
    });
    add({
      id: 'my-work',
      label: label('dialogs.palette.myWork'),
      icon: <BriefcaseBusiness size={15} />,
      run: act(() => {
        useTabs.getState().activate(null);
        openMyWork();
      }),
    });
    if (accounts.some((a) => a.provider === 'github'))
      add({
        id: 'org-prs',
        label: label('dialogs.palette.orgPrs'),
        icon: <GitPullRequest size={15} />,
        run: act(() => {
          useTabs.getState().activate(null);
          openOrgPulls();
        }),
      });
    if (aiEnabled)
      add({
        id: 'deployments',
        label: label('deployments.palette'),
        icon: <PackageOpen size={15} />,
        run: act(() => {
          useTabs.getState().activate(null);
          openDeployments();
        }),
      });
    add({
      id: 'home',
      label: label('dialogs.palette.home'),
      icon: <House size={15} />,
      shortcut: formatShortcut({ mod: true, shift: true, key: 'H' }, t),
      run: act(() => useTabs.getState().activate(null)),
    });
    add({
      id: 'theme',
      label: label(kind === 'dark' ? 'dialogs.palette.lightTheme' : 'dialogs.palette.darkTheme'),
      icon: kind === 'dark' ? <Sun size={15} /> : <Moon size={15} />,
      run: act(() => useSettings.getState().set({ theme: kind === 'dark' ? 'light' : 'dark' })),
    });
    // Langue suivante, en boucle (le nom est affiché dans sa propre langue).
    const next =
      LANGUAGES[(LANGUAGES.findIndex((l) => l.code === language) + 1) % LANGUAGES.length];
    add({
      id: 'language',
      label: t('dialogs.palette.language', { language: next.name }),
      hint: languageInfo(language).name,
      icon: <Languages size={15} />,
      run: act(() => useSettings.getState().set({ language: next.code })),
    });

    if (activePath && repo) {
      const branches = repo.refs.filter((r) => r.kind !== 'tag');
      const refKind = (r: RefInfo) =>
        t(
          r.kind === 'remote'
            ? 'dialogs.palette.remote'
            : r.isHead
              ? 'dialogs.palette.current'
              : 'dialogs.palette.local',
        );
      for (const r of branches) {
        list.push({
          id: `ref-${r.name}`,
          section: 'branches',
          label: r.shorthand,
          hint: refKind(r),
          icon: <GitBranch size={15} />,
          run: act(() => void git.checkoutRef(activePath, r)),
        });
      }
    }

    for (const t of tabs) {
      list.push({
        id: `tab-${t.id}`,
        section: 'tabs',
        label: aliases[t.path] ?? repoName(t.path),
        hint: t.path,
        icon: <FolderGit2 size={15} />,
        run: act(() => useTabs.getState().activate(t.id)),
      });
    }

    for (const r of sortRecent(recent)) {
      if (tabs.some((t) => t.path === r.path)) continue;
      list.push({
        id: `recent-${r.path}`,
        section: 'recent',
        label: aliases[r.path] ?? r.name,
        hint: r.path,
        icon: <FolderGit2 size={15} />,
        run: act(() => void openRepo(r.path)),
      });
    }

    // Dépôts des espaces de travail (ni ouverts, ni récents) : chemin relatif en indice.
    const known = new Set([...tabs.map((t) => t.path), ...recent.map((r) => r.path)]);
    for (const r of wsRepos) {
      if (known.has(r.path)) continue;
      known.add(r.path);
      list.push({
        id: `ws-${r.path}`,
        section: 'workspaces',
        label: aliases[r.path] ?? repoName(r.path),
        hint: r.relative || r.path,
        icon: <FolderGit2 size={15} />,
        run: act(() => void openRepo(r.path)),
      });
    }
    // Comptes : ouvre les Réglages sur le compte.
    for (const a of accounts) {
      list.push({
        id: `account-${a.id}`,
        section: 'accounts',
        label: a.label || a.username,
        hint: `${a.username} · ${a.host}`,
        icon: <AccountAvatar account={a} size={18} />,
        run: act(() => useUi.getState().open({ kind: 'accounts', accountId: a.id })),
      });
    }
    return list;
  }, [
    activePath,
    repo,
    recent,
    tabs,
    aliases,
    accounts,
    kind,
    close,
    t,
    language,
    wsRepos,
    aiEnabled,
    assistantOk,
    profiles,
    runCommands,
    scripts,
    scriptOptions,
  ]);
}
