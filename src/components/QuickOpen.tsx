import { RepoIcon } from './RepoIcon';
import { AnimatePresence, motion } from 'motion/react';
import {
  ChevronRight,
  Download,
  Folder,
  FolderGit2,
  FolderOpen,
  FolderPlus,
  House,
  Search,
} from 'lucide-react';
import {
  memo,
  useDeferredValue,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { useChunks } from '../hooks/useChunks';
import { useT } from '../i18n';
import { openRepo, openRepoFolder } from '../lib/open';
import { formatShortcut } from '../lib/shortcuts';
import { repoName, sortRecent, useRecent } from '../store/recent';
import {
  hasLabelPrefixes,
  labelsOf,
  parseLabelQuery,
  useRepoLabels,
  type RepoLabel,
} from '../store/repoLabels';
import { LabelChips } from './RepoLabels';
import { useTabs } from '../store/tabs';
import { useUi } from '../store/ui';
import { buildWorkspaceTree, visibleWorkspaceRows } from '../lib/workspaceTree';
import { useWorkspaces } from '../store/workspaces';

/** Dossiers repliés d'un espace : clés « racine:chemin » ramenées au chemin relatif. */
const prefixed = (collapsed: ReadonlySet<string>, root: string) =>
  new Set(
    [...collapsed].filter((k) => k.startsWith(`${root}:`)).map((k) => k.slice(root.length + 1)),
  );

interface Entry {
  id: string;
  section: 'home' | 'actions' | 'recent' | 'workspaces';
  icon: ReactNode;
  label: string;
  hint?: string;
  /** Dépôt déjà ouvert dans un onglet. */
  opened?: boolean;
  /** Chemin du dépôt (étiquettes). */
  path?: string;
  /** Arborescence des espaces de travail : profondeur et dossier (repliable). */
  depth?: number;
  dir?: { open: boolean };
  run: () => void;
}

/**
 * Correspondance : tous les mots dans le libellé, l'indice ou le nom d'une étiquette du
 * dépôt ; les mots `#xxx` exigent une étiquette dont le nom commence par `xxx`.
 */
const matches = (
  entry: Entry,
  query: { words: string[]; labels: string[] },
  labels: RepoLabel[],
) => {
  const text = `${entry.label} ${entry.hint ?? ''} ${labels.map((l) => l.name).join(' ')}`;
  return (
    query.words.every((w) => text.toLowerCase().includes(w)) &&
    hasLabelPrefixes(labels, query.labels)
  );
};

/**
 * Ouverture rapide (bouton « + » de la barre d'onglets) : page d'accueil, ouvrir / cloner /
 * créer, dépôts récents, puis dépôts des espaces de travail en arborescence ; la recherche
 * filtre les dépôts (les actions restent affichées).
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
  const workspaces = useWorkspaces((s) => s.workspaces);
  // Dossiers repliés de l'arborescence (« racine:chemin relatif »), le temps du panneau.
  const [collapsed, setCollapsed] = useState<ReadonlySet<string>>(new Set());
  const tabs = useTabs((s) => s.tabs);
  const aliases = useTabs((s) => s.aliases);
  const allLabels = useRepoLabels((s) => s.labels);
  const assignments = useRepoLabels((s) => s.assignments);
  const [query, setQuery] = useState('');
  // `-1` : sélection automatique (premier dépôt trouvé pendant une recherche, sinon l'accueil).
  const [active, setActive] = useState(-1);
  const ref = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const [left, setLeft] = useState(at.x);

  // Garde le panneau dans la fenêtre (astuce React : `useLayoutEffect` mesure avant
  // l'affichage, sans saut visible).
  useLayoutEffect(() => {
    const width = ref.current?.offsetWidth ?? 420;
    setLeft(Math.max(8, Math.min(at.x, window.innerWidth - width - 8)));
  }, [at.x]);

  // Astuce React : `useDeferredValue` laisse le champ réagir à chaque frappe ; la liste
  // (dépôts récents et ceux de tous les espaces de travail) se recalcule ensuite, en
  // priorité basse, sur la dernière valeur.
  const deferredQuery = useDeferredValue(query);
  const parsed = parseLabelQuery(deferredQuery);
  const searching = parsed.words.length + parsed.labels.length > 0;

  const entries = useMemo<Entry[]>(() => {
    const openPaths = new Set(tabs.map((tab) => tab.path));
    const open = (path: string) => () => {
      close();
      void openRepo(path);
    };
    const keep = (entry: Entry) =>
      !searching ||
      matches(entry, parsed, entry.path ? labelsOf(allLabels, assignments, entry.path) : []);
    const run = (action: () => void) => () => {
      close();
      action();
    };
    const list: Entry[] = [
      {
        id: 'home',
        section: 'home',
        icon: <House size={16} />,
        label: t('app.quickOpen.home'),
        hint: t('app.quickOpen.homeHint'),
        run: run(() => useTabs.getState().activate(null)),
      },
      {
        id: 'open',
        section: 'actions',
        icon: <FolderOpen size={16} />,
        label: t('app.tabs.openRepo'),
        hint: formatShortcut({ mod: true, key: 'O' }, t),
        run: run(() => void openRepoFolder()),
      },
      {
        id: 'clone',
        section: 'actions',
        icon: <Download size={16} />,
        label: t('app.tabs.cloneRepo'),
        hint: formatShortcut({ mod: true, shift: true, key: 'O' }, t),
        run: run(() => useUi.getState().open({ kind: 'clone' })),
      },
      {
        id: 'create',
        section: 'actions',
        icon: <FolderPlus size={16} />,
        label: t('app.tabs.createRepo'),
        run: run(() => useUi.getState().open({ kind: 'init' })),
      },
    ];
    for (const r of sortRecent(recent)) {
      const entry: Entry = {
        id: `r:${r.path}`,
        section: 'recent',
        icon: <FolderGit2 size={16} />,
        label: aliases[r.path] ?? r.name,
        hint: r.path,
        opened: openPaths.has(r.path),
        path: r.path,
        run: open(r.path),
      };
      if (keep(entry)) list.push(entry);
    }
    // Espaces de travail : un nœud par espace, puis ses dossiers et dépôts. En recherche,
    // seuls les dépôts trouvés restent, dossiers dépliés.
    for (const ws of workspaces) {
      const repos = (scans[ws.path]?.scan?.repos ?? []).filter((r) =>
        keep({
          id: '',
          section: 'workspaces',
          icon: null,
          label: repoName(r.path),
          hint: r.relative || r.path,
          path: r.path,
          run: () => undefined,
        }),
      );
      if (!repos.length) continue;
      const rootKey = `${ws.path}:`;
      const rootOpen = searching || !collapsed.has(rootKey);
      list.push(dirEntry(rootKey, repoName(ws.path), ws.path, 0, rootOpen));
      if (rootOpen) {
        for (const { node, depth } of visibleWorkspaceRows(
          buildWorkspaceTree(repos),
          searching ? new Set() : prefixed(collapsed, ws.path),
        )) {
          if (node.kind === 'dir') {
            const key = `${ws.path}:${node.path}`;
            list.push(
              dirEntry(key, node.name, node.path, depth + 1, searching || !collapsed.has(key)),
            );
          } else {
            list.push({
              id: `w:${node.repo.path}`,
              section: 'workspaces',
              icon: <FolderGit2 size={16} />,
              label: aliases[node.repo.path] ?? (node.name || repoName(node.repo.path)),
              opened: openPaths.has(node.repo.path),
              path: node.repo.path,
              depth: depth + 1,
              run: open(node.repo.path),
            });
          }
        }
      }
    }
    return list;

    function dirEntry(
      key: string,
      name: string,
      hint: string,
      depth: number,
      isOpen: boolean,
    ): Entry {
      return {
        id: `d:${key}`,
        section: 'workspaces',
        icon: isOpen ? <FolderOpen size={16} /> : <Folder size={16} />,
        label: name,
        hint: depth === 0 ? hint : undefined,
        depth,
        dir: { open: isOpen },
        run: () =>
          setCollapsed((c) => {
            const next = new Set(c);
            if (next.has(key)) next.delete(key);
            else next.add(key);
            return next;
          }),
      };
    }
    // `parsed` dépend de `deferredQuery` (déjà dans les dépendances).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    recent,
    scans,
    workspaces,
    tabs,
    aliases,
    t,
    deferredQuery,
    collapsed,
    allLabels,
    assignments,
  ]);

  const shown = entries;
  const repoCount = shown.filter((e) => e.path).length;
  const auto = searching
    ? Math.max(
        0,
        shown.findIndex((e) => e.path),
      )
    : 0;
  const current = Math.min(active < 0 ? auto : active, shown.length - 1);
  // Longue liste (centaines de dépôts) : lignes montées par tranches ; la ligne choisie au
  // clavier l'est toujours.
  const { limit, more, sentinel } = useChunks(shown.length, deferredQuery);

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
    else if (
      shown[current]?.dir &&
      ((e.key === 'ArrowLeft' && shown[current].dir.open) ||
        (e.key === 'ArrowRight' && !shown[current].dir.open))
    )
      shown[current].run();
    else if (e.key === 'Escape') close();
    else return;
    e.preventDefault();
  };

  const titles: Record<Entry['section'], string | null> = {
    home: null,
    actions: null,
    recent: t('app.quickOpen.recent'),
    workspaces: t('app.quickOpen.workspaces'),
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
            setActive(-1);
          }}
        />
        {!query && allLabels.length > 0 && (
          <span className="qo-label-hint faint">{t('labels.quickOpenHint')}</span>
        )}
      </label>
      <div className="qo-list" ref={listRef} role="listbox">
        {shown.slice(0, Math.max(limit, current + 1)).map((entry, i) => {
          const newSection = i > 0 && shown[i - 1].section !== entry.section;
          return (
            <QuickItem
              key={entry.id}
              entry={entry}
              index={i}
              active={i === current}
              title={(i === 0 || newSection) && titles[entry.section]}
              separator={newSection}
              onHover={setActive}
            />
          );
        })}
        {more && <div ref={sentinel} className="list-more" aria-hidden />}
        {searching && !repoCount && <div className="qo-empty">{t('app.quickOpen.none')}</div>}
      </div>
    </motion.div>
  );
}

/**
 * Ligne de la recherche rapide. Astuce React : `memo` et un booléen `active` (pas l'index
 * courant) : survoler une ligne ne redessine que l'ancienne et la nouvelle ligne active.
 */
const QuickItem = memo(function QuickItem({
  entry,
  index,
  active,
  title,
  separator,
  onHover,
}: {
  entry: Entry;
  index: number;
  active: boolean;
  /** Titre de section à afficher avant la ligne (première de sa section). */
  title: string | null | false;
  separator: boolean;
  onHover: (index: number) => void;
}) {
  const t = useT();
  return (
    <div>
      {separator && <div className="qo-sep" role="separator" />}
      {title && <div className="qo-title">{title}</div>}
      <button
        type="button"
        role="option"
        aria-selected={active}
        aria-expanded={entry.dir ? entry.dir.open : undefined}
        className={`qo-item${active ? ' active' : ''}${entry.section === 'home' ? ' home' : ''}${entry.dir ? ' dir' : ''}`}
        style={entry.depth ? { paddingLeft: 10 + entry.depth * 16 } : undefined}
        onMouseEnter={() => onHover(index)}
        onClick={entry.run}
        title={entry.hint ?? entry.path}
      >
        {entry.dir ? (
          <ChevronRight size={13} className={`qo-chevron${entry.dir.open ? ' open' : ''}`} />
        ) : (
          // Dépôt d'un espace de travail : place du chevron gardée, pour que son icône soit
          // décalée d'un cran sous celle de son dossier.
          entry.depth !== undefined && <span className="qo-chevron" aria-hidden />
        )}
        <span className="qo-icon">
          {entry.path ? <RepoIcon path={entry.path} fallback={entry.icon} /> : entry.icon}
        </span>
        <span className="qo-label">{entry.label}</span>
        {entry.path && <LabelChips path={entry.path} className="qo-labels" />}
        {entry.opened && <span className="qo-opened">{t('app.quickOpen.opened')}</span>}
        {entry.hint && <span className="qo-hint">{entry.hint}</span>}
      </button>
    </div>
  );
});
