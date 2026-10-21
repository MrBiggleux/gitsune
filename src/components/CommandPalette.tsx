import { AnimatePresence, motion } from 'motion/react';
import {
  Archive,
  ArrowDownToLine,
  ArrowUpFromLine,
  Download,
  FolderGit2,
  FolderOpen,
  FolderPlus,
  GitBranch,
  GitBranchPlus,
  GitPullRequest,
  HardDrive,
  House,
  Moon,
  RefreshCw,
  Search,
  Settings,
  Sun,
  Tag,
  UserRound,
  Workflow,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useThemeKind } from '../hooks/useTheme';
import { git } from '../lib/actions';
import { openRepo, openRepoFolder } from '../lib/open';
import type { RefInfo } from '../lib/types';
import { repoName, sortRecent, useRecent } from '../store/recent';
import { useRepos } from '../store/repos';
import { useSettings } from '../store/settings';
import { useTabs } from '../store/tabs';
import { useUi } from '../store/ui';
import { Kbd } from './ui';

interface Command {
  id: string;
  section: string;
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
        return c.section === 'Actions' || n <= 6;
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
        aria-label="Palette de commandes"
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
            placeholder="Action, branche, dépôt…"
            spellCheck={false}
          />
          <Kbd>Échap</Kbd>
        </div>
        <div className="palette-list" ref={listRef} role="listbox">
          {results.length === 0 && <div className="palette-empty">Aucun résultat</div>}
          {results.map((c, i) => {
            // Titre de section au changement de section ; avec une requête, les résultats sont
            // triés par pertinence : pas de titres.
            const showHeader = !query.trim() && c.section !== results[i - 1]?.section;
            return (
              <div key={c.id}>
                {showHeader && <div className="palette-section">{c.section}</div>}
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
            <Kbd>↑</Kbd> <Kbd>↓</Kbd> naviguer
          </span>
          <span>
            <Kbd>Entrée</Kbd> valider
          </span>
        </div>
      </motion.div>
    </motion.div>
  );
}

/** Commandes disponibles selon le contexte (onglet actif, dépôts récents…). */
function useCommands(close: () => void): Command[] {
  const { tabs, activeId } = useTabs();
  const activePath = tabs.find((t) => t.id === activeId)?.path ?? null;
  const repo = useRepos((s) => (activePath ? s.repos[activePath] : undefined));
  const recent = useRecent((s) => s.repos);
  const kind = useThemeKind();

  return useMemo(() => {
    const ui = useUi.getState();
    const act = (fn: () => void) => () => {
      close();
      fn();
    };
    const list: Command[] = [];
    const add = (c: Omit<Command, 'section'>, section = 'Actions') => list.push({ ...c, section });

    if (activePath && repo?.info) {
      const p = activePath;
      const head = repo.info.head;
      add({
        id: 'fetch',
        label: 'Récupérer (fetch)',
        icon: <RefreshCw size={15} />,
        run: act(() => void git.fetch(p)),
      });
      add({
        id: 'pull',
        label: 'Tirer (pull)',
        hint: head.upstream ?? undefined,
        icon: <ArrowDownToLine size={15} />,
        run: act(() => void git.pull(p)),
      });
      add({
        id: 'push',
        label: 'Pousser (push)',
        hint: head.branch ?? undefined,
        icon: <ArrowUpFromLine size={15} />,
        run: act(() => void git.push(p)),
      });
      add({
        id: 'branch',
        label: 'Nouvelle branche…',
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
        id: 'stash',
        label: 'Remiser les modifications…',
        icon: <Archive size={15} />,
        run: act(() => ui.open({ kind: 'stash', path: p })),
      });
      if (head.commit) {
        add({
          id: 'tag',
          label: 'Nouveau tag…',
          icon: <Tag size={15} />,
          run: act(() => ui.open({ kind: 'tag', path: p, target: head.commit! })),
        });
      }
      add({
        id: 'flow',
        label: 'Git Flow…',
        icon: <Workflow size={15} />,
        run: act(() => ui.open({ kind: 'flow', path: p })),
      });
      add({
        id: 'lfs',
        label: 'Git LFS…',
        icon: <HardDrive size={15} />,
        run: act(() => ui.open({ kind: 'lfs', path: p })),
      });
      add({
        id: 'prs',
        label: 'Pull requests',
        icon: <GitPullRequest size={15} />,
        run: act(() => useRepos.getState().setView(p, { kind: 'prs' })),
      });
    }

    add({
      id: 'open',
      label: 'Ouvrir un dépôt…',
      icon: <FolderOpen size={15} />,
      shortcut: 'Ctrl+O',
      run: act(() => void openRepoFolder()),
    });
    add({
      id: 'clone',
      label: 'Cloner un dépôt…',
      icon: <Download size={15} />,
      shortcut: 'Ctrl+Maj+O',
      run: act(() => ui.open({ kind: 'clone' })),
    });
    add({
      id: 'init',
      label: 'Créer un dépôt…',
      icon: <FolderPlus size={15} />,
      run: act(() => ui.open({ kind: 'init' })),
    });
    add({
      id: 'accounts',
      label: 'Comptes et clés SSH',
      icon: <UserRound size={15} />,
      run: act(() => ui.open({ kind: 'accounts' })),
    });
    add({
      id: 'settings',
      label: 'Réglages',
      icon: <Settings size={15} />,
      shortcut: 'Ctrl+,',
      run: act(() => ui.open({ kind: 'settings' })),
    });
    add({
      id: 'home',
      label: 'Accueil',
      icon: <House size={15} />,
      shortcut: 'Ctrl+Maj+H',
      run: act(() => useTabs.getState().activate(null)),
    });
    add({
      id: 'theme',
      label: kind === 'dark' ? 'Passer au thème clair' : 'Passer au thème sombre',
      icon: kind === 'dark' ? <Sun size={15} /> : <Moon size={15} />,
      run: act(() => useSettings.getState().set({ theme: kind === 'dark' ? 'light' : 'dark' })),
    });

    if (activePath && repo) {
      const branches = repo.refs.filter((r) => r.kind !== 'tag');
      const label = (r: RefInfo) =>
        r.kind === 'remote' ? 'distante' : r.isHead ? 'actuelle' : 'locale';
      for (const r of branches) {
        list.push({
          id: `ref-${r.name}`,
          section: 'Branches',
          label: r.shorthand,
          hint: label(r),
          icon: <GitBranch size={15} />,
          run: act(() => void git.checkoutRef(activePath, r)),
        });
      }
    }

    for (const t of tabs) {
      list.push({
        id: `tab-${t.id}`,
        section: 'Onglets ouverts',
        label: repoName(t.path),
        hint: t.path,
        icon: <FolderGit2 size={15} />,
        run: act(() => useTabs.getState().activate(t.id)),
      });
    }

    for (const r of sortRecent(recent)) {
      if (tabs.some((t) => t.path === r.path)) continue;
      list.push({
        id: `recent-${r.path}`,
        section: 'Dépôts récents',
        label: r.name,
        hint: r.path,
        icon: <FolderGit2 size={15} />,
        run: act(() => void openRepo(r.path)),
      });
    }
    return list;
  }, [activePath, repo, recent, tabs, kind, close]);
}
