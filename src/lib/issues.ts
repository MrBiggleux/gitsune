/**
 * Outils des issues et des projets : ce que chaque hébergeur permet, couleurs des
 * étiquettes (données de l'hébergeur), nom de branche pour une issue, colonnes d'un tableau.
 */
import { useT, type MessageKey } from '../i18n';
import type {
  Issue,
  IssueQuery,
  IssueUser,
  ProjectBoard,
  ProjectItem,
  ProjectOption,
  ProviderKind,
} from './types';

/** Hébergeurs dont Gitsune gère les issues. */
const ISSUE_PROVIDERS: ProviderKind[] = ['github', 'gitlab', 'azure', 'bitbucket'];

export const supportsIssues = (provider: ProviderKind | null | undefined) =>
  !!provider && ISSUE_PROVIDERS.includes(provider);

/** Ce que l'interface propose selon l'hébergeur. */
export interface IssueFeatures {
  /** Fermer comme « non prévue » (GitHub ; état « Removed » d'Azure ; « wontfix » de Bitbucket). */
  notPlanned: boolean;
  /** Tableaux (projets) : pas chez Bitbucket. */
  boards: boolean;
  /** Ajouter une issue à un projet à la main : GitHub seulement (ailleurs, c'est d'office). */
  addToProject: boolean;
  /** Créer un projet depuis Gitsune (GitHub ; ailleurs, chez l'hébergeur). */
  createProject: boolean;
  /** Nom de l'onglet des tableaux : « Projets » (GitHub) ou « Tableaux » (GitLab, Azure). */
  boardsTab: 'projects' | 'boards';
  /** Préfixe des branches créées pour une issue (Azure : le type de l'élément). */
  branchPrefix: (issue: Pick<Issue, 'workItemType'>) => string;
}

export function issueFeatures(provider: ProviderKind | null | undefined): IssueFeatures {
  return {
    notPlanned: provider !== 'gitlab',
    boards: provider !== 'bitbucket',
    addToProject: provider === 'github',
    createProject: provider === 'github',
    boardsTab: provider === 'github' ? 'projects' : 'boards',
    branchPrefix: (issue) =>
      provider === 'azure' && issue.workItemType
        ? issue.workItemType
            .toLowerCase()
            .replace(/[^a-z0-9]+/g, '-')
            .replace(/^-|-$/g, '') || 'issue'
        : 'issue',
  };
}

/** Nom affiché d'une personne : son nom s'il est connu, sinon son identifiant. */
export const userName = (user: Pick<IssueUser, 'login' | 'name'>) => user.name || user.login;

export const DEFAULT_ISSUE_QUERY: IssueQuery = {
  state: 'open',
  labels: [],
  assignedToMe: false,
  createdByMe: false,
  search: '',
};

/** Requête par défaut (issues ouvertes, sans filtre) : celle du compteur et de la barre latérale. */
export const isDefaultQuery = (q: IssueQuery) =>
  q.state === 'open' && !q.labels.length && !q.assignedToMe && !q.createdByMe && !q.search.trim();

/** `rrggbb` (ou `#rgb`) → composantes 0..255 ; gris neutre si illisible. */
function rgb(hex: string): [number, number, number] {
  let h = hex.trim().replace(/^#/, '');
  if (h.length === 3) h = [...h].map((c) => c + c).join('');
  if (!/^[0-9a-f]{6}$/i.test(h)) return [139, 148, 158];
  return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16)) as [number, number, number];
}

/** Luminance relative (WCAG) d'une couleur hexadécimale. */
export function luminance(hex: string): number {
  const [r, g, b] = rgb(hex).map((v) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

const DARK_TEXT = '#111';

/**
 * Couleurs d'une étiquette : son fond tel que défini chez l'hébergeur (une donnée, pas une
 * couleur du thème) et le texte le plus lisible dessus, noir ou blanc selon la luminance.
 */
export function labelColors(hex: string): { background: string; color: string } {
  const [r, g, b] = rgb(hex);
  const light = luminance(hex) + 0.05;
  const contrastWithDark = light / (luminance(DARK_TEXT) + 0.05);
  const contrastWithWhite = 1.05 / light;
  return {
    background: `rgb(${r} ${g} ${b})`,
    color: contrastWithDark >= contrastWithWhite ? DARK_TEXT : '#fff',
  };
}

/**
 * Nom de branche pour une issue : `issue-123-titre-court` (minuscules, sans accents ni
 * caractères interdits par Git, cinq mots au plus).
 */
export function issueBranchName(number: number, title: string, prefix = 'issue'): string {
  const slug = title
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 5)
    .join('-')
    .slice(0, 40)
    .replace(/-+$/, '');
  return slug ? `${prefix}-${number}-${slug}` : `${prefix}-${number}`;
}

/**
 * Couleur d'une option de projet : nommée chez GitHub (→ variable du thème) ou couleur
 * d'étiquette en hexadécimal (listes GitLab : une donnée de l'hébergeur, gardée telle quelle).
 */
export function optionColorVar(color: string | null | undefined): string {
  if (color && /^[0-9a-f]{6}$/i.test(color)) return `#${color}`;
  switch (color) {
    case 'blue':
      return 'var(--info)';
    case 'green':
      return 'var(--ok)';
    case 'yellow':
      return 'var(--warn)';
    case 'orange':
      return 'var(--lane-1)';
    case 'red':
      return 'var(--error)';
    case 'pink':
      return 'var(--lane-6)';
    case 'purple':
      return 'var(--lane-3)';
    default:
      return 'var(--text-faint)';
  }
}

export interface BoardColumn {
  /** Option du champ ; `null` : colonne « Sans statut ». */
  option: ProjectOption | null;
  items: ProjectItem[];
}

/**
 * Colonnes d'un tableau : une par option du champ « Status », dans son ordre, plus
 * « Sans statut » en tête s'il y a des éléments sans option connue.
 */
export function boardColumns(board: ProjectBoard): BoardColumn[] {
  const options = board.statusField?.options ?? [];
  const known = new Set(options.map((o) => o.id));
  const columns: BoardColumn[] = options.map((option) => ({
    option,
    items: board.items.filter((i) => i.status === option.id),
  }));
  const orphans = board.items.filter((i) => !i.status || !known.has(i.status));
  return orphans.length ? [{ option: null, items: orphans }, ...columns] : columns;
}

/** État d'une issue (ouverte, terminée, non prévue…) : clé de texte et classe de ton. */
export function issueStateInfo(issue: Pick<Issue, 'state' | 'stateReason'>): {
  key: MessageKey;
  tone: string;
} {
  if (issue.state === 'open') return { key: 'issues.state.open', tone: 'open' };
  switch (issue.stateReason) {
    case 'not-planned':
      return { key: 'issues.state.notPlanned', tone: 'not-planned' };
    case 'duplicate':
      return { key: 'issues.state.duplicate', tone: 'not-planned' };
    case 'completed':
      return { key: 'issues.state.completed', tone: 'completed' };
    default:
      return { key: 'issues.state.closed', tone: 'completed' };
  }
}

const BITBUCKET_KINDS = ['bug', 'enhancement', 'proposal', 'task'] as const;

/**
 * Libellé d'un type : les sortes Bitbucket (en minuscules) sont traduites ; les types Azure
 * (Bug, User Story…) restent tels que l'organisation les a nommés.
 */
export function useWorkItemLabel() {
  const t = useT();
  return (kind: string) =>
    (BITBUCKET_KINDS as readonly string[]).includes(kind)
      ? t(`issues.bitbucketKinds.${kind as (typeof BITBUCKET_KINDS)[number]}`)
      : kind;
}
