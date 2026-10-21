import { AnimatePresence, motion } from 'motion/react';
import { Download, FolderGit2, FolderOpen, FolderPlus, House, Search } from 'lucide-react';
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useT } from '../i18n';
import { openRepo, openRepoFolder } from '../lib/open';
import { formatShortcut } from '../lib/shortcuts';
import { repoName, sortRecent, useRecent } from '../store/recent';
import { useTabs } from '../store/tabs';
import { useUi } from '../store/ui';
import { useWorkspaces, workspaceRepos } from '../store/workspaces';

interface Entry {
  id: string;
  section: 'home' | 'recent' | 'workspaces' | 'actions';
  icon: ReactNode;
  label: string;
  hint?: string;
  /** Dépôt déjà ouvert dans un onglet. */
  opened?: boolean;
  run: () => void;
}

/** Correspondance simple : tous les mots de la recherche dans le libellé ou l'indice. */
const matches = (entry: Entry, words: string[]) => {
  const text = `${entry.label} ${entry.hint ?? ''}`.toLowerCase();
  return words.every((w) => text.includes(w));
};

/**
 * Ouverture rapide (bouton « + » de la barre d'onglets) : page d'accueil, dépôts récents et
 * dépôts des espaces de travail, filtrés au clavier, puis ouvrir / cloner / créer.
 */
export function QuickOpen() {
  const at = useUi((s) => s.quickOpen);
  return <AnimatePresence>{at && <QuickOpenPanel key="quick" at={at} />}</AnimatePresence>;
}

function QuickOpenPanel({ at }: { at: { x: number; y: number } }) {
  const t = useT();
  const close = () => useUi.getState().setQuickOpen(null);
  const recent = useRecent((s) => s.repos);
  const scans = useWorkspaces((s) => s.scans);
  const tabs = useTabs((s) => s.tabs);
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const ref = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const [left, setLeft] = useState(at.x);

  // Garde le panneau dans la fenêtre (astuce React : `useLayoutEffect` mesure avant
  // l'affichage, sans saut visible).
  useLayoutEffect(() => {
    const width = ref.current?.offsetWidth ?? 420;
    setLeft(Math.max(8, Math.min(at.x, window.innerWidth - width - 8)));
  }, [at.x]);

  const entries = useMemo<Entry[]>(() => {
    const openPaths = new Set(tabs.map((tab) => tab.path));
    const open = (path: string) => () => {
      close();
      void openRepo(path);
    };
    const list: Entry[] = [
      {
        id: 'home',
        section: 'home',
        icon: <House size={16} />,
        label: t('app.quickOpen.home'),
        hint: t('app.quickOpen.homeHint'),
        run: () => {
          close();
          useTabs.getState().activate(null);
        },
      },
    ];
    const seen = new Set<string>();
    for (const r of sortRecent(recent)) {
      seen.add(r.path);
      list.push({
        id: `r:${r.path}`,
        section: 'recent',
        icon: <FolderGit2 size={16} />,
        label: r.name,
        hint: r.path,
        opened: openPaths.has(r.path),
        run: open(r.path),
      });
    }
    for (const r of workspaceRepos({ scans })) {
      if (seen.has(r.path)) continue;
      seen.add(r.path);
      list.push({
        id: `w:${r.path}`,
        section: 'workspaces',
        icon: <FolderGit2 size={16} />,
        label: repoName(r.path),
        hint: r.relative || r.path,
        opened: openPaths.has(r.path),
        run: open(r.path),
      });
    }
    list.push(
      {
        id: 'open',
        section: 'actions',
        icon: <FolderOpen size={16} />,
        label: t('app.tabs.openRepo'),
        hint: formatShortcut({ mod: true, key: 'O' }, t),
        run: () => {
          close();
          void openRepoFolder();
        },
      },
      {
        id: 'clone',
        section: 'actions',
        icon: <Download size={16} />,
        label: t('app.tabs.cloneRepo'),
        hint: formatShortcut({ mod: true, shift: true, key: 'O' }, t),
        run: () => {
          close();
          useUi.getState().open({ kind: 'clone' });
        },
      },
      {
        id: 'create',
        section: 'actions',
        icon: <FolderPlus size={16} />,
        label: t('app.tabs.createRepo'),
        run: () => {
          close();
          useUi.getState().open({ kind: 'init' });
        },
      },
    );
    return list;
  }, [recent, scans, tabs, t]);

  const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const shown = words.length
    ? entries.filter((e) => e.section === 'actions' || matches(e, words))
    : entries;
  const repoCount = shown.filter(
    (e) => e.section === 'recent' || e.section === 'workspaces',
  ).length;
  const current = Math.min(active, shown.length - 1);

  // Fermeture : clic à l'extérieur.
  useEffect(() => {
    const onDown = (e: MouseEvent) => {
      if (!ref.current?.contains(e.target as Node)) useUi.getState().setQuickOpen(null);
    };
    window.addEventListener('mousedown', onDown, true);
    return () => window.removeEventListener('mousedown', onDown, true);
  }, []);

  useEffect(() => {
    listRef.current?.querySelector('.qo-item.active')?.scrollIntoView({ block: 'nearest' });
  }, [current]);

  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowDown') setActive((current + 1) % shown.length);
    else if (e.key === 'ArrowUp') setActive((current - 1 + shown.length) % shown.length);
    else if (e.key === 'Enter') shown[current]?.run();
    else if (e.key === 'Escape') close();
    else return;
    e.preventDefault();
  };

  const titles: Record<Entry['section'], string | null> = {
    home: null,
    recent: t('app.quickOpen.recent'),
    workspaces: t('app.quickOpen.workspaces'),
    actions: t('app.quickOpen.other'),
  };

  return (
    <motion.div
      ref={ref}
      className="quick-open"
      style={{ left, top: at.y }}
      initial={{ opacity: 0, y: -6, scale: 0.98 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      exit={{ opacity: 0, y: -4, transition: { duration: 0.1 } }}
      transition={{ duration: 0.14, ease: [0.2, 0.8, 0.2, 1] }}
      onKeyDown={onKey}
    >
      <label className="qo-search">
        <Search size={15} />
        <input
          autoFocus
          placeholder={t('app.quickOpen.placeholder')}
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setActive(0);
          }}
        />
      </label>
      <div className="qo-list" ref={listRef} role="listbox">
        {shown.map((entry, i) => (
          <div key={entry.id}>
            {titles[entry.section] && shown[i - 1]?.section !== entry.section && (
              <div className="qo-title">{titles[entry.section]}</div>
            )}
            {entry.section === 'actions' &&
              shown[i - 1]?.section !== 'actions' &&
              !repoCount &&
              words.length > 0 && <div className="qo-empty">{t('app.quickOpen.none')}</div>}
            <button
              type="button"
              role="option"
              aria-selected={i === current}
              className={`qo-item${i === current ? ' active' : ''}${entry.section === 'home' ? ' home' : ''}`}
              onMouseMove={() => setActive(i)}
              onClick={entry.run}
              title={entry.hint}
            >
              <span className="qo-icon">{entry.icon}</span>
              <span className="qo-label">{entry.label}</span>
              {entry.opened && <span className="qo-opened">{t('app.quickOpen.opened')}</span>}
              {entry.hint && <span className="qo-hint">{entry.hint}</span>}
            </button>
          </div>
        ))}
      </div>
    </motion.div>
  );
}
