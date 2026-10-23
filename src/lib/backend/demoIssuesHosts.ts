/*
 * Issues de démonstration des autres hébergeurs : GitLab (« kitsune-themes », tableaux à
 * listes d'étiquettes), Azure Boards (« notylus-web », éléments de travail et tableaux
 * d'équipe) et Bitbucket (« kitsune-docs », sans tableaux). Données fictives.
 */
import type {
  HostedRepo,
  IssueComment,
  IssueLabel,
  IssueStateReason,
  IssueUser,
  LinkedPullRequest,
  ProjectField,
  ProjectItem,
} from '../types';
import type { DemoIssue, DemoIssueStore, DemoProject } from './demoIssues';

const H = 3600;
const D = 24 * H;
let serial = 0;

const now = () => Math.floor(Date.now() / 1000);

/** Fabrique d'issues d'un dépôt : dates relatives, commentaires, valeurs par défaut. */
function maker(people: IssueUser[], labels: IssueLabel[], url: (n: number) => string) {
  const t = now();
  const who = (login: string) =>
    people.find((p) => p.login === login) ?? { login, avatarUrl: null, name: null };
  const comment = (login: string, ago: number, body: string): IssueComment => ({
    id: `C${++serial}`,
    author: who(login),
    body,
    url: `#comment-${serial}`,
    createdAt: t - ago,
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
      closed?: IssueStateReason;
      milestone?: string;
      kind?: string;
      stateName?: string;
      body?: string;
      thread?: IssueComment[];
      linked?: LinkedPullRequest[];
      column?: string;
    },
  ): DemoIssue & { column?: string } => {
    const thread = (p.thread ?? []).map((c) => ({ ...c, url: `${url(number)}${c.url}` }));
    return {
      id: String(number),
      number,
      title,
      state: p.closed ? 'closed' : 'open',
      stateReason: p.closed ?? null,
      author: who(p.author),
      labels: (p.labels ?? []).map(
        (name) => labels.find((l) => l.name === name) ?? { name, color: '', description: null },
      ),
      assignees: (p.assignees ?? []).map(who),
      comments: thread.length,
      milestone: p.milestone ?? null,
      url: url(number),
      createdAt: t - p.created,
      updatedAt: t - p.updated,
      closedAt: p.closed ? t - p.updated : null,
      workItemType: p.kind ?? null,
      stateName: p.stateName ?? null,
      body: p.body ?? '',
      thread,
      linked: p.linked ?? [],
      column: p.column,
    };
  };
  return { issue, comment };
}

const boardItem = (
  issue: DemoIssue,
  repository: string,
  status: string | null,
  iteration: string | null,
): ProjectItem => ({
  id: String(issue.number),
  kind: 'issue',
  contentId: issue.id,
  number: issue.number,
  title: issue.title,
  url: issue.url,
  state: issue.state,
  repository,
  labels: issue.labels,
  assignees: issue.assignees,
  status,
  iteration,
  workItemType: issue.workItemType ?? null,
});

/* ── GitLab ────────────────────────────────────────────────────────────────── */

const GITLAB_LABELS: IssueLabel[] = [
  { name: 'To Do', color: 'f0ad4e', description: 'Prêt à être pris' },
  { name: 'Doing', color: '428bca', description: 'En cours' },
  { name: 'Review', color: '8e44ad', description: 'En relecture (merge request ouverte)' },
  { name: 'bug', color: 'd9534f', description: 'Anomalie' },
  { name: 'thème', color: '5cb85c', description: 'Nouvelle palette ou retouche' },
  { name: 'accessibilité', color: '009966', description: 'Contrastes, lecteurs d’écran' },
  { name: 'documentation', color: '6699cc', description: null },
];

const GITLAB_PEOPLE: IssueUser[] = [
  { login: 'MrBiggleux', avatarUrl: null, name: null },
  { login: 'nadia.benali', avatarUrl: null, name: 'Nadia Benali' },
  { login: 'julien.dupont', avatarUrl: null, name: 'Julien Dupont' },
  { login: 'camille.rousseau', avatarUrl: null, name: 'Camille Rousseau' },
];

export function buildGitlabIssues(hosted: HostedRepo): DemoIssueStore {
  const web = hosted.webUrl;
  const url = (n: number) => `${web}/-/issues/${n}`;
  const mr = (n: number, title: string, state: LinkedPullRequest['state']) => ({
    number: n,
    title,
    url: `${web}/-/merge_requests/${n}`,
    state,
  });
  const { issue, comment } = maker(GITLAB_PEOPLE, GITLAB_LABELS, url);
  const issues: DemoIssue[] = [
    issue(14, 'Thème « Nord » : contraste insuffisant des commentaires', {
      author: 'nadia.benali',
      labels: ['bug', 'accessibilité', 'Doing'],
      assignees: ['MrBiggleux'],
      created: 4 * D,
      updated: 2 * H,
      milestone: '1.1',
      body: [
        'Les commentaires du thème **Nord** ont un contraste de 3,1:1 sur le fond principal.',
        '',
        'Objectif : au moins **4,5:1** (WCAG AA). Capture et mesures dans [le rapport](https://wcag.example.org/rapport-nord).',
      ].join('\n'),
      thread: [
        comment(
          'MrBiggleux',
          30 * H,
          'Bien vu. Je remonte la luminance de `--syn-comment` à 62 %.',
        ),
        comment('nadia.benali', 5 * H, 'Parfait, je relirai la MR.'),
      ],
      linked: [mr(9, 'fix(nord): contraste des commentaires', 'open')],
    }),
    issue(13, 'Ajouter un thème « Solarized clair »', {
      author: 'julien.dupont',
      labels: ['thème', 'To Do'],
      created: 6 * D,
      updated: 1 * D,
      milestone: '1.1',
      body: 'La variante claire de Solarized manque. Reprendre les valeurs officielles d’Ethan Schoonover.',
    }),
    issue(12, 'Exporter un thème au format VS Code', {
      author: 'MrBiggleux',
      labels: ['Review'],
      assignees: ['camille.rousseau'],
      created: 9 * D,
      updated: 7 * H,
      milestone: '1.1',
      body: 'Générer un `package.json` d’extension et le fichier `themes/*.json` à partir de nos variables.',
      linked: [mr(8, 'feat(export): thèmes VS Code', 'open')],
    }),
    issue(11, 'Prévisualisation en direct dans le README', {
      author: 'camille.rousseau',
      labels: ['documentation'],
      created: 12 * D,
      updated: 3 * D,
      body: 'Une image par thème, régénérée par la CI.',
    }),
    issue(10, 'Le thème « Dracula » écrase la couleur des liens', {
      author: 'nadia.benali',
      labels: ['bug', 'To Do'],
      assignees: ['nadia.benali'],
      created: 14 * D,
      updated: 2 * D,
      milestone: '1.0.2',
    }),
    issue(9, 'Pipeline rouge : la vérification des contrastes échoue', {
      author: 'MrBiggleux',
      kind: 'incident',
      labels: ['Doing'],
      assignees: ['MrBiggleux'],
      created: 1 * D,
      updated: 50 * 60,
      body: 'Le job `contrast-check` échoue depuis la mise à jour de l’image Node 22.',
    }),
    issue(8, 'Palette « Monokai » : variantes Pro', {
      author: 'julien.dupont',
      labels: ['thème', 'accessibilité'],
      created: 20 * D,
      updated: 8 * D,
    }),
    issue(7, 'Guide de contribution pour les nouveaux thèmes', {
      author: 'MrBiggleux',
      labels: ['documentation'],
      created: 30 * D,
      updated: 18 * D,
      closed: 'completed',
      milestone: '1.0',
    }),
    issue(6, 'Variables de couleur des voies du graphe', {
      author: 'camille.rousseau',
      labels: ['thème'],
      assignees: ['camille.rousseau'],
      created: 35 * D,
      updated: 21 * D,
      closed: 'completed',
      milestone: '1.0',
    }),
  ];

  /** Listes de chaque tableau et étiquettes de son périmètre. */
  const boards: Record<string, { lists: string[]; scope: string[] }> = {
    '31': { lists: ['To Do', 'Doing', 'Review'], scope: [] },
    '32': { lists: ['To Do', 'Doing'], scope: ['accessibilité'] },
  };
  const field = (id: string): ProjectField => ({
    id: 'gitlab-lists',
    name: '',
    kind: 'single-select',
    options: [
      { id: 'open', name: 'Open', color: 'gray', description: null },
      ...boards[id].lists.map((name) => {
        const label = GITLAB_LABELS.find((l) => l.name === name)!;
        return { id: name, name, color: label.color, description: label.description };
      }),
      { id: 'closed', name: 'Closed', color: 'green', description: null },
    ],
  });
  const project = (id: string, title: string): DemoProject => ({
    summary: {
      id,
      number: Number(id),
      title,
      url: `${web}/-/boards/${id}`,
      owner: hosted.owner,
      description: null,
      closed: false,
      linked: true,
      items: 0,
    },
    fields: [field(id)],
    items: [],
  });
  const columnOf = (issue: DemoIssue, lists: string[]) =>
    issue.state === 'closed'
      ? 'closed'
      : (lists.find((l) => issue.labels.some((x) => x.name === l)) ?? 'open');

  return {
    provider: 'gitlab',
    base: web,
    issues,
    projects: [project('31', 'Développement'), project('32', 'Accessibilité')],
    labels: GITLAB_LABELS,
    people: GITLAB_PEOPLE,
    kinds: [],
    singleAssignee: false,
    issueUrl: url,
    boardItems: (store, p) => {
      const { lists, scope } = boards[p.summary.id];
      return store.issues
        .filter((i) => scope.every((s) => i.labels.some((l) => l.name === s)))
        .map((i) =>
          boardItem(i, `${hosted.owner}/${hosted.name}`, columnOf(i, lists), i.milestone),
        );
    },
    // Comme GitLab : les étiquettes des autres listes partent, celle de la colonne arrive ;
    // « Closed » ferme l'issue, toute autre colonne la rouvre.
    onMove: (_store, p, issue, optionId) => {
      const { lists } = boards[p.summary.id];
      const column = optionId ?? 'open';
      issue.labels = issue.labels.filter((l) => !lists.includes(l.name) || l.name === column);
      const label = GITLAB_LABELS.find((l) => l.name === column);
      if (label && !issue.labels.some((l) => l.name === column)) issue.labels.push(label);
      const closed = column === 'closed';
      issue.state = closed ? 'closed' : 'open';
      issue.stateReason = closed ? 'completed' : null;
      issue.closedAt = closed ? now() : null;
    },
  };
}

/* ── Azure Boards ──────────────────────────────────────────────────────────── */

const AZURE_TAGS: IssueLabel[] = ['accessibilité', 'éditeur', 'export', 'performance', 'sync'].map(
  (name) => ({ name, color: '', description: null }),
);

const AZURE_PEOPLE: IssueUser[] = [
  { login: 's.fournier@contoso.example', avatarUrl: null, name: 'S. Fournier' },
  { login: 'lea.martin@contoso.example', avatarUrl: null, name: 'Léa Martin' },
  { login: 'julien.dupont@contoso.example', avatarUrl: null, name: 'Julien Dupont' },
  { login: 'nadia.benali@contoso.example', avatarUrl: null, name: 'Nadia Benali' },
];

const AZURE_KINDS = ['Bug', 'User Story', 'Task', 'Feature', 'Epic'];

/** Colonnes des tableaux d'équipe et état associé à chaque colonne. */
const AZURE_BOARDS: Record<
  string,
  { title: string; types: string[]; columns: [string, string, string][] }
> = {
  'team-notylus/stories': {
    title: 'Stories',
    types: ['User Story', 'Bug'],
    columns: [
      ['New', 'New', 'gray'],
      ['Active', 'Active', 'blue'],
      ['Resolved', 'Resolved', 'blue'],
      ['Closed', 'Closed', 'green'],
    ],
  },
  'team-notylus/features': {
    title: 'Features',
    types: ['Feature'],
    columns: [
      ['New', 'New', 'gray'],
      ['In Progress', 'Active', 'blue'],
      ['Done', 'Closed', 'green'],
    ],
  },
};

export function buildAzureIssues(hosted: HostedRepo): DemoIssueStore {
  const project = hosted.project ?? hosted.name;
  const projectWeb = `https://dev.azure.com/${hosted.owner}/${encodeURIComponent(project)}`;
  const url = (n: number) => `${projectWeb}/_workitems/edit/${n}`;
  const pr = (n: number, title: string, state: LinkedPullRequest['state']) => ({
    number: n,
    title,
    url: `${hosted.webUrl}/pullrequest/${n}`,
    state,
  });
  const { issue, comment } = maker(AZURE_PEOPLE, AZURE_TAGS, url);
  const me = AZURE_PEOPLE[0].login;
  const issues: DemoIssue[] = [
    issue(1214, 'L’export PDF coupe les tableaux larges', {
      author: 'lea.martin@contoso.example',
      kind: 'Bug',
      stateName: 'Active',
      labels: ['export'],
      assignees: [me],
      created: 3 * D,
      updated: 3 * H,
      milestone: 'Sprint 15',
      body: [
        '### Étapes de reproduction',
        '1. Créer une note avec un tableau de 12 colonnes',
        '2. **Exporter › PDF**',
        '',
        'Résultat : les colonnes au-delà de la marge sont perdues.',
        '',
        'Attendu : réduction automatique ou passage en paysage.',
      ].join('\n'),
      thread: [
        comment(me, 20 * H, 'Reproduit avec Chromium 128. Le moteur ignore `table-layout: fixed`.'),
      ],
      linked: [pr(118, 'fix(export): tableaux larges en paysage', 'open')],
    }),
    issue(1213, 'Synchronisation : conflit lors d’une édition hors ligne', {
      author: 'julien.dupont@contoso.example',
      kind: 'Bug',
      stateName: 'New',
      labels: ['sync'],
      created: 2 * D,
      updated: 1 * D,
      milestone: 'Sprint 15',
    }),
    issue(1212, 'En tant que rédacteur, je veux insérer un sommaire automatique', {
      author: 'nadia.benali@contoso.example',
      kind: 'User Story',
      stateName: 'Active',
      labels: ['éditeur'],
      assignees: ['nadia.benali@contoso.example'],
      created: 8 * D,
      updated: 5 * H,
      milestone: 'Sprint 15',
      body: 'Critères d’acceptation :\n- titres H1 à H3\n- mise à jour à l’enregistrement\n- liens cliquables dans l’export PDF',
      column: 'Active',
    }),
    issue(1211, 'En tant que lecteur, je veux un mode sombre pour l’aperçu', {
      author: me,
      kind: 'User Story',
      stateName: 'Resolved',
      labels: ['accessibilité'],
      assignees: ['lea.martin@contoso.example'],
      created: 12 * D,
      updated: 1 * D,
      milestone: 'Sprint 14',
      linked: [pr(112, 'feat(preview): mode sombre', 'merged')],
    }),
    issue(1210, 'En tant qu’utilisateur, je veux coller des images depuis le presse-papiers', {
      author: 'julien.dupont@contoso.example',
      kind: 'User Story',
      stateName: 'New',
      labels: ['éditeur'],
      created: 15 * D,
      updated: 4 * D,
    }),
    issue(1209, 'Mesurer le temps d’ouverture des grosses notes', {
      author: me,
      kind: 'Task',
      stateName: 'Active',
      labels: ['performance'],
      assignees: [me],
      created: 5 * D,
      updated: 9 * H,
      milestone: 'Sprint 15',
    }),
    issue(1208, 'Collaboration en temps réel', {
      author: me,
      kind: 'Feature',
      stateName: 'Active',
      labels: ['sync'],
      created: 40 * D,
      updated: 2 * D,
      body: 'Plusieurs personnes modifient la même note, avec curseurs visibles.',
      column: 'In Progress',
    }),
    issue(1207, 'Exports (PDF, Word, HTML)', {
      author: 'lea.martin@contoso.example',
      kind: 'Feature',
      stateName: 'New',
      labels: ['export'],
      created: 45 * D,
      updated: 6 * D,
    }),
    issue(1206, 'L’éditeur perd le focus après un glisser-déposer', {
      author: 'nadia.benali@contoso.example',
      kind: 'Bug',
      stateName: 'Closed',
      closed: 'completed',
      labels: ['éditeur'],
      assignees: ['nadia.benali@contoso.example'],
      created: 20 * D,
      updated: 6 * D,
      milestone: 'Sprint 14',
    }),
    issue(1205, 'Prise en charge d’Internet Explorer 11', {
      author: 'julien.dupont@contoso.example',
      kind: 'User Story',
      stateName: 'Removed',
      closed: 'not-planned',
      created: 60 * D,
      updated: 30 * D,
    }),
  ];

  const projects: DemoProject[] = Object.entries(AZURE_BOARDS).map(([id, b], i) => ({
    summary: {
      id,
      number: i + 1,
      title: b.title,
      url: `${projectWeb}/_boards/board/t/Notylus%20Team/${b.title}`,
      owner: 'Notylus Team',
      description: b.types.join(', '),
      closed: false,
      linked: true,
      items: 0,
    },
    fields: [
      {
        id: 'WEF_DEMO_Kanban.Column',
        name: '',
        kind: 'single-select',
        options: b.columns.map(([name, , color]) => ({
          id: name,
          name,
          color,
          description: null,
        })),
      },
    ],
    items: [],
  }));
  const columnOf = (issue: DemoIssue & { column?: string }, board: (typeof AZURE_BOARDS)[string]) =>
    (issue.column && board.columns.some(([c]) => c === issue.column) ? issue.column : null) ??
    board.columns.find(([, state]) => state === issue.stateName)?.[0] ??
    null;

  return {
    provider: 'azure',
    base: projectWeb,
    issues,
    projects,
    labels: AZURE_TAGS,
    people: AZURE_PEOPLE,
    kinds: AZURE_KINDS,
    singleAssignee: true,
    issueUrl: url,
    stateName: (issue) =>
      issue.state === 'open' ? 'New' : issue.stateReason === 'not-planned' ? 'Removed' : 'Closed',
    boardItems: (store, p) => {
      const board = AZURE_BOARDS[p.summary.id];
      return store.issues
        .filter((i) => board.types.includes(i.workItemType ?? '') && i.stateName !== 'Removed')
        .map((i) =>
          boardItem(i, `${hosted.owner}/${hosted.name}`, columnOf(i, board), i.milestone),
        );
    },
    // Comme Azure : la colonne fixe l'état associé pour le type de l'élément.
    onMove: (_store, p, issue, optionId) => {
      const board = AZURE_BOARDS[p.summary.id];
      const column = board.columns.find(([c]) => c === optionId) ?? board.columns[0];
      (issue as DemoIssue & { column?: string }).column = column[0];
      issue.stateName = column[1];
      const closed = column[1] === 'Closed';
      issue.state = closed ? 'closed' : 'open';
      issue.stateReason = closed ? 'completed' : null;
      issue.closedAt = closed ? now() : null;
    },
  };
}

/* ── Bitbucket ─────────────────────────────────────────────────────────────── */

const BITBUCKET_COMPONENTS: IssueLabel[] = ['API', 'guide', 'site'].map((name) => ({
  name,
  color: '',
  description: null,
}));

const BITBUCKET_PEOPLE: IssueUser[] = [
  { login: '{6f1c2a9e-0d3b-4f7a-9c51-2b8e4d7a1f30}', avatarUrl: null, name: 'MrBiggleux' },
  { login: '{a83d5c12-7e44-4b0f-8a6e-91c3f2d5b7e8}', avatarUrl: null, name: 'Léa Martin' },
  { login: '{c2e97b40-5a1f-4d8c-b3e6-7f0a9d1c4e25}', avatarUrl: null, name: 'Camille Rousseau' },
];

export function buildBitbucketIssues(hosted: HostedRepo): DemoIssueStore {
  const web = hosted.webUrl;
  const url = (n: number) => `${web}/issues/${n}`;
  const { issue, comment } = maker(BITBUCKET_PEOPLE, BITBUCKET_COMPONENTS, url);
  const [me, lea, camille] = BITBUCKET_PEOPLE.map((p) => p.login);
  const issues: DemoIssue[] = [
    issue(23, 'Lien mort vers la page « Raccourcis clavier »', {
      author: lea,
      kind: 'bug',
      stateName: 'new',
      labels: ['guide'],
      created: 2 * D,
      updated: 6 * H,
      body: 'Dans `docs/guide/demarrer.md`, le lien [Raccourcis](raccourcis.md) renvoie une 404 sur le site publié.',
      thread: [
        comment(me, 3 * H, 'Le fichier a été renommé en `raccourcis-clavier.md`, je corrige.'),
      ],
    }),
    issue(22, 'Documenter l’API des thèmes', {
      author: me,
      kind: 'task',
      stateName: 'open',
      labels: ['API'],
      assignees: [me],
      created: 5 * D,
      updated: 1 * D,
      milestone: 'v2',
    }),
    issue(21, 'Proposer une recherche plein texte sur le site', {
      author: camille,
      kind: 'proposal',
      stateName: 'on hold',
      labels: ['site'],
      created: 11 * D,
      updated: 4 * D,
      body: 'Lunr ou Pagefind ? Pagefind fonctionne sans serveur et indexe au moment de la construction.',
    }),
    issue(20, 'Captures d’écran en mode sombre', {
      author: lea,
      kind: 'enhancement',
      stateName: 'open',
      labels: ['guide'],
      assignees: [lea],
      created: 14 * D,
      updated: 2 * D,
      milestone: 'v2',
    }),
    issue(19, 'Traduire le guide en serbe', {
      author: camille,
      kind: 'task',
      stateName: 'resolved',
      closed: 'completed',
      labels: ['guide'],
      assignees: [camille],
      created: 30 * D,
      updated: 9 * D,
    }),
    issue(18, 'Version PDF du guide', {
      author: me,
      kind: 'proposal',
      stateName: 'wontfix',
      closed: 'not-planned',
      created: 40 * D,
      updated: 25 * D,
    }),
  ];
  return {
    provider: 'bitbucket',
    base: web,
    issues,
    projects: [],
    labels: BITBUCKET_COMPONENTS,
    people: BITBUCKET_PEOPLE,
    kinds: ['bug', 'enhancement', 'proposal', 'task'],
    singleAssignee: true,
    viewer: me,
    issueUrl: url,
    stateName: (issue) =>
      issue.state === 'open'
        ? 'open'
        : issue.stateReason === 'not-planned'
          ? 'wontfix'
          : issue.stateReason === 'duplicate'
            ? 'duplicate'
            : 'resolved',
  };
}
