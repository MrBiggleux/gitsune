/*
 * Issues et projets de la démonstration. Dépôt « gitsune » sur GitHub : une quinzaine
 * d'issues, des commentaires, deux projets avec un champ « Status » (Todo, In progress,
 * Done). Les dépôts GitLab, Azure DevOps et Bitbucket de la démo ont les leurs (voir
 * demoIssuesHosts.ts). L'état vit dans ces modules ; demo.ts en renvoie des copies.
 */
import type {
  HostedRepo,
  Issue,
  IssueComment,
  IssueDetail,
  IssueLabel,
  IssueQuery,
  IssueUpdate,
  IssueUser,
  LinkedPullRequest,
  NewIssue,
  ProjectBoard,
  ProjectField,
  ProjectItem,
  ProjectItemMove,
  ProjectSummary,
  ProviderKind,
} from '../types';
import { buildAzureIssues, buildBitbucketIssues, buildGitlabIssues } from './demoIssuesHosts';

const LABELS: IssueLabel[] = [
  { name: 'bug', color: 'd73a4a', description: 'Quelque chose ne fonctionne pas' },
  { name: 'enhancement', color: 'a2eeef', description: 'Nouvelle fonction ou amélioration' },
  { name: 'documentation', color: '0075ca', description: 'Documentation à écrire ou corriger' },
  {
    name: 'good first issue',
    color: '7057ff',
    description: 'Idéal pour une première contribution',
  },
  { name: 'help wanted', color: '008672', description: 'Un coup de main serait bienvenu' },
  { name: 'performance', color: 'fbca04', description: null },
  { name: 'interface', color: 'c5def5', description: 'Interface et ergonomie' },
  { name: 'windows', color: '0052cc', description: 'Propre à Windows' },
  { name: 'duplicate', color: 'cfd3d7', description: 'Existe déjà' },
  { name: 'wontfix', color: 'ffffff', description: 'Ne sera pas corrigé' },
];

const avatar = (login: string): string | null =>
  login === 'MrBiggleux' ? 'https://avatars.githubusercontent.com/u/25501848?s=96' : null;
const person = (login: string): IssueUser => ({ login, avatarUrl: avatar(login) });

const PEOPLE = ['MrBiggleux', 'camille-rousseau', 'lea-martin', 'julien-dupont', 'nadia-benali'];

export interface DemoIssue extends Issue {
  body: string;
  thread: IssueComment[];
  linked: LinkedPullRequest[];
}

export interface DemoProject {
  summary: ProjectSummary;
  fields: ProjectField[];
  items: ProjectItem[];
}

export interface DemoIssueStore {
  provider: ProviderKind;
  base: string;
  issues: DemoIssue[];
  projects: DemoProject[];
  /** Étiquettes du dépôt et personnes assignables (sélecteurs). */
  labels: IssueLabel[];
  people: IssueUser[];
  /** Types d'élément proposés à la création (Azure, Bitbucket). */
  kinds: string[];
  singleAssignee: boolean;
  /** Identifiant de la personne connectée, s'il diffère du nom du compte (Bitbucket). */
  viewer?: string;
  /** Adresse d'une issue créée. */
  issueUrl: (number: number) => string;
  /** État nommé après une fermeture ou une réouverture (Azure, Bitbucket). */
  stateName?: (issue: DemoIssue) => string | null;
  /**
   * Cartes calculées d'après les issues (GitLab : étiquettes et état ; Azure : colonne et
   * état), au lieu d'une liste gardée à part comme chez GitHub.
   */
  boardItems?: (store: DemoIssueStore, project: DemoProject) => ProjectItem[];
  /** Déplacement d'une carte : l'issue suit (étiquettes et état chez GitLab, état chez Azure). */
  onMove?: (
    store: DemoIssueStore,
    project: DemoProject,
    issue: DemoIssue,
    optionId: string | null,
  ) => void;
}

/** Cartes d'un projet de la démo. */
const itemsOf = (store: DemoIssueStore, project: DemoProject) =>
  store.boardItems ? store.boardItems(store, project) : project.items;

/** Personne du dépôt d'après son identifiant (ou une nouvelle, sans avatar). */
const who = (store: DemoIssueStore, login: string): IssueUser =>
  store.people.find((p) => p.login === login) ?? person(login);

/** Étiquette du dépôt d'après son nom (les tags Azure peuvent être nouveaux, sans couleur). */
const labelNamed = (store: DemoIssueStore, name: string): IssueLabel =>
  store.labels.find((l) => l.name === name) ?? { name, color: '', description: null };

const stores = new Map<string, DemoIssueStore>();
let serial = 0;

/** Issues et projets d'un dépôt de la démo (gitsune, kitsune-themes, notylus-web, kitsune-docs). */
export function demoIssueStore(hosted: HostedRepo): DemoIssueStore {
  const key = `${hosted.provider}:${hosted.owner}/${hosted.name}`;
  let store = stores.get(key);
  if (!store) {
    store =
      hosted.provider === 'github' && hosted.name === 'gitsune'
        ? buildGitsune(hosted)
        : hosted.provider === 'gitlab' && hosted.name === 'kitsune-themes'
          ? buildGitlabIssues(hosted)
          : hosted.provider === 'azure' && hosted.name === 'notylus-web'
            ? buildAzureIssues(hosted)
            : hosted.provider === 'bitbucket' && hosted.name === 'kitsune-docs'
              ? buildBitbucketIssues(hosted)
              : emptyStore(hosted);
    stores.set(key, store);
  }
  return store;
}

function emptyStore(hosted: HostedRepo): DemoIssueStore {
  return {
    provider: hosted.provider,
    base: hosted.webUrl,
    issues: [],
    projects: [],
    labels: [],
    people: [],
    kinds: [],
    singleAssignee: hosted.provider === 'azure' || hosted.provider === 'bitbucket',
    issueUrl: (n) => `${hosted.webUrl}/issues/${n}`,
  };
}

function buildGitsune(hosted: HostedRepo): DemoIssueStore {
  const now = Math.floor(Date.now() / 1000);
  const h = 3600;
  const d = 24 * h;
  const base = `https://github.com/${hosted.owner}/${hosted.name}`;
  const labelsOf = (names: string[]) => LABELS.filter((l) => names.includes(l.name));
  const comment = (login: string, ago: number, body: string): IssueComment => ({
    id: `IC_${++serial}`,
    author: person(login),
    body,
    url: `${base}/issues#comment-${serial}`,
    createdAt: now - ago,
  });
  const pr = (number: number, title: string, state: LinkedPullRequest['state']) => ({
    number,
    title,
    url: `${base}/pull/${number}`,
    state,
  });
  const issue = (
    number: number,
    title: string,
    p: {
      author: string;
      labels?: string[];
      assignees?: string[];
      created: number;
      updated: number;
      closed?: Issue['stateReason'];
      milestone?: string;
      body?: string;
      thread?: IssueComment[];
      linked?: LinkedPullRequest[];
    },
  ): DemoIssue => {
    const thread = p.thread ?? [];
    return {
      id: `I_${number}`,
      number,
      title,
      state: p.closed ? 'closed' : 'open',
      stateReason: p.closed ?? null,
      author: person(p.author),
      labels: labelsOf(p.labels ?? []),
      assignees: (p.assignees ?? []).map(person),
      comments: thread.length,
      milestone: p.milestone ?? null,
      url: `${base}/issues/${number}`,
      createdAt: now - p.created,
      updatedAt: now - p.updated,
      closedAt: p.closed ? now - p.updated : null,
      body: p.body ?? '',
      thread,
      linked: p.linked ?? [],
    };
  };

  const issues: DemoIssue[] = [
    issue(62, 'Le graphe saccade au-delà de 50 000 commits', {
      author: 'camille-rousseau',
      labels: ['bug', 'performance'],
      assignees: ['MrBiggleux'],
      created: 3 * d,
      updated: 25 * 60,
      milestone: 'v0.4',
      body: [
        'Sur le dépôt du noyau Linux (plus d’un million de commits), le défilement du graphe devient saccadé dès que l’on dépasse **50 000 lignes**.',
        '',
        '### Étapes',
        '1. Cloner un gros dépôt',
        '2. Ouvrir le graphe et faire défiler vite vers le bas',
        '3. Observer les images figées',
        '',
        'Profil Chrome : la plupart du temps passe dans `computeLanes`. Voir aussi #50.',
        '',
        '```ts',
        'for (const row of rows) lanes = computeLanes(lanes, row); // recalculé à chaque page',
        '```',
      ].join('\n'),
      thread: [
        comment(
          'MrBiggleux',
          2 * d,
          'Reproduit ici aussi. Les voies sont recalculées depuis le début à chaque page : il faudrait garder l’état de la dernière ligne.',
        ),
        comment(
          'lea-martin',
          30 * h,
          'Je peux regarder la partie virtualisation si besoin. `@tanstack/react-virtual` gère déjà bien les grandes listes.',
        ),
        comment(
          'MrBiggleux',
          25 * 60,
          'Correctif en cours dans #50, avec un cache des voies par page. Retour bienvenu !',
        ),
      ],
      linked: [pr(50, 'perf(log): pagination et virtualisation du graphe', 'open')],
    }),
    issue(61, 'Ajouter un thème « Solarized clair »', {
      author: 'nadia-benali',
      labels: ['enhancement', 'interface', 'good first issue'],
      created: 4 * d,
      updated: 4 * d,
      body: 'Les palettes sont des variables CSS (`src/styles/themes.css`) : ajouter Solarized clair devrait être simple. Bonne première contribution !',
    }),
    issue(60, 'Push refusé sans message clair quand le jeton a expiré', {
      author: 'julien-dupont',
      labels: ['bug'],
      assignees: ['MrBiggleux', 'camille-rousseau'],
      created: 5 * d,
      updated: 6 * h,
      milestone: 'v0.4',
      body: 'Après expiration du jeton GitHub, le push échoue avec « erreur réseau ». Il faudrait proposer de renouveler le jeton dans la fenêtre des comptes.',
      thread: [
        comment(
          'camille-rousseau',
          4 * d,
          'Le code HTTP 401 est bien reçu, il est simplement mal traduit côté moteur.',
        ),
        comment('julien-dupont', 6 * h, 'Merci ! Je teste la branche dès qu’elle est poussée.'),
      ],
    }),
    issue(59, 'Documenter les raccourcis clavier du graphe', {
      author: 'lea-martin',
      labels: ['documentation', 'good first issue'],
      assignees: ['lea-martin'],
      created: 6 * d,
      updated: 2 * d,
      body: 'Une page dans la documentation et une aide accessible avec `?` dans l’application.',
      linked: [pr(49, 'docs: guide des raccourcis clavier', 'open')],
    }),
    issue(58, 'Chemins longs sous Windows : échec du checkout', {
      author: 'julien-dupont',
      labels: ['bug', 'windows', 'help wanted'],
      created: 8 * d,
      updated: 3 * d,
      body: 'Avec des chemins de plus de 260 caractères, le checkout échoue (`core.longpaths` non pris en compte).',
      thread: [
        comment(
          'MrBiggleux',
          3 * d,
          'libgit2 lit bien `core.longpaths` ; à vérifier avec le manifeste de l’application.',
        ),
      ],
    }),
    issue(57, 'Glisser-déposer une branche sur une autre pour la fusionner', {
      author: 'MrBiggleux',
      labels: ['enhancement', 'interface'],
      assignees: ['MrBiggleux'],
      created: 9 * d,
      updated: 9 * d,
      milestone: 'v0.5',
      body: 'Comme dans d’autres clients : déposer une branche sur une autre propose fusion ou rebase.',
    }),
    issue(56, 'Afficher les signatures GPG et SSH des commits', {
      author: 'camille-rousseau',
      labels: ['enhancement'],
      created: 11 * d,
      updated: 7 * d,
      body: 'Un badge « Vérifié » dans le détail du commit, comme sur GitHub.',
      thread: [comment('nadia-benali', 7 * d, '+1, surtout pour les signatures SSH.')],
    }),
    issue(55, 'Le diff ignore les fins de ligne CRLF', {
      author: 'nadia-benali',
      labels: ['bug'],
      assignees: ['camille-rousseau'],
      created: 13 * d,
      updated: 5 * d,
      body: 'Un fichier converti de LF en CRLF apparaît modifié mais le diff est vide.',
    }),
    issue(54, 'Recherche dans les messages de commit', {
      author: 'lea-martin',
      labels: ['enhancement', 'performance'],
      assignees: ['lea-martin', 'julien-dupont'],
      created: 15 * d,
      updated: 8 * d,
      milestone: 'v0.5',
      body: 'Filtrer le graphe par texte, auteur ou date sans tout recharger.',
    }),
    issue(46, 'Menu contextuel coupé en bas de la fenêtre', {
      author: 'julien-dupont',
      labels: ['bug', 'interface'],
      created: 20 * d,
      updated: 18 * d,
      closed: 'completed',
      body: 'Le menu dépasse de la fenêtre quand on clique tout en bas du graphe.',
      linked: [pr(45, 'feat(conflicts): assistant de résolution à trois volets', 'merged')],
    }),
    issue(44, 'Couleurs de branches illisibles en thème clair', {
      author: 'camille-rousseau',
      labels: ['bug', 'interface'],
      assignees: ['MrBiggleux'],
      created: 25 * d,
      updated: 21 * d,
      closed: 'completed',
      linked: [pr(42, 'feat(graph): couleurs de branches et voies compactes', 'merged')],
    }),
    issue(43, 'Prendre en charge Mercurial', {
      author: 'nadia-benali',
      labels: ['wontfix'],
      created: 30 * d,
      updated: 28 * d,
      closed: 'not-planned',
      body: 'Gitsune reste un client Git : Mercurial n’est pas prévu.',
      thread: [
        comment(
          'MrBiggleux',
          28 * d,
          'Merci pour l’idée, mais nous restons concentrés sur Git. Je ferme.',
        ),
      ],
    }),
    issue(41, 'Le graphe saccade sur les gros dépôts', {
      author: 'julien-dupont',
      labels: ['duplicate', 'performance'],
      created: 32 * d,
      updated: 3 * d,
      closed: 'duplicate',
      body: 'Voir #62.',
    }),
    issue(40, 'Onglets : regrouper les dépôts comme dans Chromium', {
      author: 'MrBiggleux',
      labels: ['enhancement', 'interface'],
      assignees: ['MrBiggleux'],
      created: 40 * d,
      updated: 33 * d,
      closed: 'completed',
    }),
    issue(39, 'Traduction serbe (latin)', {
      author: 'lea-martin',
      labels: ['documentation', 'help wanted'],
      created: 45 * d,
      updated: 36 * d,
      closed: 'completed',
    }),
  ];

  const item = (
    id: string,
    target: DemoIssue | null,
    status: string | null,
    extra: Partial<ProjectItem> = {},
  ): ProjectItem => ({
    id,
    kind: target ? 'issue' : 'draft-issue',
    contentId: target?.id ?? `DI_${id}`,
    number: target?.number ?? null,
    title: target?.title ?? '',
    url: target?.url ?? null,
    state: target?.state ?? null,
    repository: target ? `${hosted.owner}/${hosted.name}` : null,
    labels: target?.labels ?? [],
    assignees: target?.assignees ?? [],
    status,
    iteration: null,
    ...extra,
  });
  const find = (n: number) => issues.find((i) => i.number === n) ?? null;
  const statusField = (prefix: string): ProjectField => ({
    id: `${prefix}_status`,
    name: 'Status',
    kind: 'single-select',
    options: [
      { id: `${prefix}_todo`, name: 'Todo', color: 'gray', description: 'Pas encore commencé' },
      {
        id: `${prefix}_doing`,
        name: 'In progress',
        color: 'yellow',
        description: 'En cours de réalisation',
      },
      { id: `${prefix}_done`, name: 'Done', color: 'green', description: 'Terminé' },
    ],
  });
  const roadmapItems = [
    item('R1', find(62), 'R_doing', { iteration: 'Sprint 12' }),
    item('R2', find(60), 'R_doing', { iteration: 'Sprint 12' }),
    item('R3', find(59), 'R_todo', { iteration: 'Sprint 12' }),
    item('R4', find(57), 'R_todo', { iteration: 'Sprint 13' }),
    item('R5', find(54), 'R_todo', { iteration: 'Sprint 13' }),
    item('R6', null, 'R_todo', {
      title: 'Préparer les notes de version 0.4',
      assignees: [person('MrBiggleux')],
    }),
    item('R7', find(44), 'R_done', { iteration: 'Sprint 11' }),
    item('R8', find(40), 'R_done', { iteration: 'Sprint 10' }),
    item('R9', null, 'R_done', {
      kind: 'pull-request',
      contentId: 'PR_42',
      number: 42,
      title: 'feat(graph): couleurs de branches et voies compactes',
      url: `${base}/pull/42`,
      state: 'merged',
      repository: `${hosted.owner}/${hosted.name}`,
      assignees: [person('MrBiggleux')],
    }),
    item('R10', find(55), null),
  ];
  const projects: DemoProject[] = [
    {
      summary: {
        id: 'PVT_roadmap',
        number: 1,
        title: 'Feuille de route Gitsune',
        url: `https://github.com/users/${hosted.owner}/projects/1`,
        owner: hosted.owner,
        description: 'Prochaines versions',
        closed: false,
        linked: true,
        items: roadmapItems.length,
      },
      fields: [
        statusField('R'),
        {
          id: 'R_sprint',
          name: 'Sprint',
          kind: 'iteration',
          options: ['Sprint 10', 'Sprint 11', 'Sprint 12', 'Sprint 13'].map((name) => ({
            id: name,
            name,
            color: null,
            description: null,
          })),
        },
      ],
      items: roadmapItems,
    },
    {
      summary: {
        id: 'PVT_ideas',
        number: 2,
        title: 'Idées et retours',
        url: `https://github.com/users/${hosted.owner}/projects/2`,
        owner: hosted.owner,
        description: null,
        closed: false,
        linked: false,
        items: 4,
      },
      fields: [statusField('I')],
      items: [
        item('I1', find(56), 'I_todo'),
        item('I2', find(61), 'I_todo'),
        item('I3', find(58), 'I_doing'),
        item('I4', null, 'I_done', { title: 'Sondage : thèmes les plus utilisés' }),
      ],
    },
  ];
  return {
    provider: 'github',
    base,
    issues,
    projects,
    labels: LABELS,
    people: PEOPLE.map(person),
    kinds: [],
    singleAssignee: false,
    issueUrl: (n) => `${base}/issues/${n}`,
  };
}

/** Liste filtrée comme la recherche GitHub (étiquettes toutes requises, texte libre). */
export function listDemoIssues(store: DemoIssueStore, query: IssueQuery, viewer: string) {
  const text = query.search.trim().toLowerCase();
  const items = store.issues
    .filter((i) =>
      query.state === 'all'
        ? true
        : query.state === 'open'
          ? i.state === 'open'
          : i.state === 'closed',
    )
    .filter((i) => query.labels.every((name) => i.labels.some((l) => l.name === name)))
    .filter((i) => !query.assignedToMe || i.assignees.some((a) => a.login === viewer))
    .filter((i) => !query.createdByMe || i.author?.login === viewer)
    .filter(
      (i) =>
        !text ||
        i.title.toLowerCase().includes(text) ||
        i.body.toLowerCase().includes(text) ||
        `#${i.number}` === text ||
        String(i.number) === text,
    )
    .sort((a, b) => b.updatedAt - a.updatedAt);
  return items.map(toIssue);
}

const toIssue = ({ body: _body, thread: _thread, linked: _linked, ...issue }: DemoIssue): Issue =>
  issue;

function issueOf(store: DemoIssueStore, number: number): DemoIssue | null {
  return store.issues.find((i) => i.number === number) ?? null;
}

export function demoIssueDetail(store: DemoIssueStore, number: number): IssueDetail | null {
  const issue = issueOf(store, number);
  if (!issue) return null;
  const projects = store.projects.flatMap((p) => {
    const item = itemsOf(store, p).find((i) => i.contentId === issue.id);
    if (!item) return [];
    const status = p.fields[0].options.find((o) => o.id === item.status)?.name ?? null;
    return [
      {
        itemId: item.id,
        projectId: p.summary.id,
        projectNumber: p.summary.number,
        projectTitle: p.summary.title,
        projectUrl: p.summary.url,
        status,
      },
    ];
  });
  return {
    issue: toIssue(issue),
    body: issue.body,
    comments: issue.thread,
    linkedPullRequests: issue.linked,
    projects,
    projectsError: null,
  };
}

/** Recopie l'issue modifiée dans les éléments de projet qui la contiennent. */
function syncItems(store: DemoIssueStore, issue: DemoIssue) {
  for (const p of store.projects) {
    p.items = p.items.map((i) =>
      i.contentId === issue.id
        ? {
            ...i,
            title: issue.title,
            state: issue.state,
            labels: issue.labels,
            assignees: issue.assignees,
          }
        : i,
    );
  }
}

export function createDemoIssue(store: DemoIssueStore, input: NewIssue, author: string): Issue {
  const now = Math.floor(Date.now() / 1000);
  const number = Math.max(0, ...store.issues.map((i) => i.number)) + 1;
  const single = (values: string[]) => (store.singleAssignee ? values.slice(0, 1) : values);
  const issue: DemoIssue = {
    id: store.provider === 'github' ? `I_${number}` : String(number),
    number,
    title: input.title.trim(),
    state: 'open',
    stateReason: null,
    author: who(store, author),
    labels: (store.provider === 'bitbucket' ? input.labels.slice(0, 1) : input.labels).map((name) =>
      labelNamed(store, name),
    ),
    assignees: single(input.assignees).map((login) => who(store, login)),
    workItemType: store.kinds.length ? (input.workItemType ?? store.kinds[0]) : null,
    stateName: store.provider === 'azure' ? 'New' : store.provider === 'bitbucket' ? 'new' : null,
    comments: 0,
    milestone: null,
    url: store.issueUrl(number),
    createdAt: now,
    updatedAt: now,
    closedAt: null,
    body: input.body,
    thread: [],
    linked: [],
  };
  store.issues.unshift(issue);
  return toIssue(issue);
}

export function updateDemoIssue(
  store: DemoIssueStore,
  number: number,
  update: IssueUpdate,
): Issue | null {
  const issue = issueOf(store, number);
  if (!issue) return null;
  const now = Math.floor(Date.now() / 1000);
  if (update.title !== undefined) issue.title = update.title;
  if (update.body !== undefined) issue.body = update.body;
  if (update.labels) issue.labels = update.labels.map((name) => labelNamed(store, name));
  if (update.assignees) issue.assignees = update.assignees.map((login) => who(store, login));
  if (update.state) {
    issue.state = update.state;
    issue.closedAt = update.state === 'closed' ? now : null;
    issue.stateReason =
      update.stateReason ?? (update.state === 'closed' ? 'completed' : 'reopened');
    issue.stateName = store.stateName?.(issue) ?? issue.stateName ?? null;
  }
  issue.updatedAt = now;
  syncItems(store, issue);
  return toIssue(issue);
}

export function commentDemoIssue(
  store: DemoIssueStore,
  number: number,
  body: string,
  author: string,
): IssueComment | null {
  const issue = issueOf(store, number);
  if (!issue) return null;
  const now = Math.floor(Date.now() / 1000);
  const comment: IssueComment = {
    id: `IC_${++serial}`,
    author: who(store, author),
    body,
    url: `${issue.url}#issuecomment-${serial}`,
    createdAt: now,
  };
  issue.thread.push(comment);
  issue.comments = issue.thread.length;
  issue.updatedAt = now;
  return comment;
}

export function demoProjectBoard(store: DemoIssueStore, projectId: string): ProjectBoard | null {
  const project = store.projects.find((p) => p.summary.id === projectId);
  if (!project) return null;
  const items = itemsOf(store, project);
  return {
    project: { ...project.summary, items: items.length },
    statusField: project.fields[0],
    fields: project.fields,
    items,
    truncated: false,
  };
}

export function moveDemoItem(store: DemoIssueStore, target: ProjectItemMove): boolean {
  const project = store.projects.find((p) => p.summary.id === target.projectId);
  if (project && store.onMove) {
    const item = itemsOf(store, project).find((i) => i.id === target.itemId);
    const issue = store.issues.find((i) => i.id === item?.contentId);
    if (!issue) return false;
    store.onMove(store, project, issue, target.optionId);
    issue.updatedAt = Math.floor(Date.now() / 1000);
    return true;
  }
  const item = project?.items.find((i) => i.id === target.itemId);
  if (!project || !item) return false;
  project.items = project.items.map((i) =>
    i.id === target.itemId ? { ...i, status: target.optionId } : i,
  );
  return true;
}

export function addDemoItem(
  store: DemoIssueStore,
  projectId: string,
  contentId: string,
): string | null {
  const project = store.projects.find((p) => p.summary.id === projectId);
  const issue = store.issues.find((i) => i.id === contentId);
  if (!project || !issue) return null;
  const existing = project.items.find((i) => i.contentId === contentId);
  if (existing) return existing.id;
  const id = `${project.summary.id}_${++serial}`;
  project.items = [
    ...project.items,
    {
      id,
      kind: 'issue',
      contentId,
      number: issue.number,
      title: issue.title,
      url: issue.url,
      state: issue.state,
      repository: store.base.split('/').slice(-2).join('/'),
      labels: issue.labels,
      assignees: issue.assignees,
      status: project.fields[0].options[0]?.id ?? null,
      iteration: null,
    },
  ];
  project.summary.items = project.items.length;
  return id;
}

/** Nouveau projet lié au dépôt, avec le champ « Status » que GitHub crée d'office. */
export function createDemoProject(
  store: DemoIssueStore,
  hosted: HostedRepo,
  title: string,
): ProjectSummary {
  const number = Math.max(0, ...store.projects.map((p) => p.summary.number)) + 1;
  const id = `PVT_new_${++serial}`;
  const option = (key: string, name: string, color: string) => ({
    id: `${id}_${key}`,
    name,
    color,
    description: null,
  });
  const project: DemoProject = {
    summary: {
      id,
      number,
      title,
      url: `https://github.com/users/${hosted.owner}/projects/${number}`,
      owner: hosted.owner,
      description: null,
      closed: false,
      linked: true,
      items: 0,
    },
    fields: [
      {
        id: `${id}_status`,
        name: 'Status',
        kind: 'single-select',
        options: [
          option('todo', 'Todo', 'green'),
          option('doing', 'In Progress', 'yellow'),
          option('done', 'Done', 'purple'),
        ],
      },
    ],
    items: [],
  };
  store.projects = [project, ...store.projects];
  return { ...project.summary };
}
