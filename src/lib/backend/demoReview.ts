/**
 * Revue de pull requests du moteur de démo : détail d'une PR (patchs réalistes, fils de
 * discussion, conversation) et actions de revue, gardées en mémoire pour la session.
 */
import type {
  NewReviewComment,
  PrComment,
  PrDetail,
  PrEvent,
  PrFile,
  PrThread,
  ProviderKind,
  PullRequest,
  ReviewState,
  ReviewSubmission,
  Reviewer,
} from '../types';

const details = new Map<string, PrDetail>();
let serial = 0;
const now = () => Math.floor(Date.now() / 1000);
const key = (path: string, number: number) => `${path}#${number}`;

/** Nouvelle ligne (côté droit) d'un patch dont le texte contient `needle`. */
export function rightLine(patch: string, needle: string): number {
  let line = 0;
  for (const text of patch.split('\n')) {
    const hunk = /^@@ -\d+(?:,\d+)? \+(\d+)/.exec(text);
    if (hunk) {
      line = Number(hunk[1]);
      continue;
    }
    if (text.startsWith('-') || text.startsWith('\\')) continue;
    if (text.includes(needle)) return line;
    line++;
  }
  return 1;
}

const REMOTE_PATCH = `@@ -738,18 +738,26 @@ pub fn push(
         tags,
     } = push_plan(&repo, options)?;
     let short_target = target.trim_start_matches("refs/heads/").to_string();

     if options.force {
-        // Poussée forcée : le serveur prend notre version, quoi qu'il contienne.
-        let expected = None;
+        // Équivalent de --force-with-lease : le serveur doit être là où on l'a vu.
+        let expected = repo.refname_to_id(&tracking).ok();
         let actual = remote_ref_id(&repo, &remote_name, &target, creds, progress)?;
-        let _ = (expected, actual);
+        if actual.is_some() && actual != expected {
+            bail!(StaleLease);
+        }
+        log::info!("poussée forcée de {short_target} : {actual:?} → {local}");
     }
     let refspec = format!(
         "{}{refname}:{target}",
         if options.force { "+" } else { "" }
     );
+    // Branche suivie mise à jour même si le serveur ne renvoie rien.
+    let mut updated = false;
     let mut callbacks = callbacks(&repo, creds, progress);
     let rejected = RefCell::new(None);
     callbacks.push_update_reference(|name, status| {`;

const ACTIONS_PATCH = `@@ -312,11 +312,14 @@ export const git = {
       const message = force
         ? t('repo.actions.forcePushMessage', {
             upstream: head.upstream ?? t('repo.actions.remoteBranch'),
             branch: head.branch,
           })
-        : t('repo.actions.behindMessage', { count: head.behind });
+        : t('repo.actions.behindMessage', {
+            upstream: head.upstream ?? t('repo.actions.remoteBranch'),
+            count: head.behind,
+          });
       confirm({
         title: t('repo.actions.forcePushTitle'),
         message,
         confirm: t('repo.actions.force'),`;

const TESTS_PATCH = `@@ -1621,6 +1621,24 @@ fn clonage_poussee_recuperation_tirage() {
     let err = remote::push(a.p(), &PushOptions::default(), &NoCredentials, &progress).unwrap_err();
     assert_eq!(err.code, ErrorCode::RejectedNonFastForward, "{err}");
+    let forced = PushOptions {
+        force: true,
+        ..Default::default()
+    };
+    // B a poussé entre-temps : la poussée forcée de A est refusée (« lease »).
+    let err = remote::push(a.p(), &forced, &NoCredentials, &progress).unwrap_err();
+    assert_eq!(err.code, ErrorCode::StaleLease, "{err}");
+    let outcome = remote::pull(a.p(), &PullOptions::default(), &NoCredentials, &progress).unwrap();
+    assert_eq!(outcome, MergeOutcome::Merged);
+    remote::push(a.p(), &PushOptions::default(), &NoCredentials, &progress).unwrap();
+
+    // Après le tirage, la poussée forcée passe : le serveur est là où on l'a vu.
+    a.commit("e.txt", "e\\n", "réécrit");
+    remote::push(a.p(), &forced, &NoCredentials, &progress).unwrap();
+    let server = git2::Repository::open_bare(&url).unwrap();
+    let tip = server.refname_to_id("refs/heads/main").unwrap();
+    assert_eq!(tip, a.head_id());
+
     // Tirage avec rebase dans B.
     b.commit("d.txt", "d\\n", "local B");`;

const LOCALE_PATCH = `@@ -88,7 +88,7 @@ export default {
     forcePushTitle: 'Pousser en forçant ?',
     forcePushMessage:
       '« {branch} » sera remplacée sur {upstream}, sauf si elle a changé depuis votre dernier fetch.',
-    behindMessage: 'La branche distante a {count} commit(s) de plus.',
+    behindMessage: '{upstream} a {count} commit(s) que vous n’avez pas : poussez en forçant ou tirez d’abord.',
     force: 'Pousser en forçant',`;

const DOCS_PATCH = `@@ -1,8 +1,22 @@
 # Raccourcis clavier

-Liste à compléter.
+Tous les raccourcis se personnalisent dans Réglages › Raccourcis.
+
+| Action | Windows / Linux | macOS |
+| --- | --- | --- |
+| Palette de commandes | Ctrl+K | ⌘K |
+| Ouvrir un dépôt | Ctrl+O | ⌘O |
+| Cloner | Ctrl+Shift+O | ⌘⇧O |
+| Fetch | Ctrl+Shift+F | ⌘⇧F |
+| Pull | Ctrl+Shift+L | ⌘⇧L |
+| Push | Ctrl+Shift+P | ⌘⇧P |
+| Aide | F1 | F1 |
+
+Dans le graphe, les flèches parcourent les commits et Entrée ouvre leur détail.

 ## Voir aussi

 - [Démarrage](demarrage.md)`;

const NORD_PATCH = `@@ -18,12 +18,14 @@
   --fg-muted: #4c566a;
   --accent: #88c0d0;
 
-  /* Commentaires : trop pâles sur le fond sombre. */
-  --syntax-comment: #4c566a;
+  /* Commentaires : contraste AA (4,6:1) sur --bg. */
+  --syntax-comment: #7b88a1;
+  --syntax-comment-style: italic;
   --syntax-keyword: #81a1c1;
   --syntax-string: #a3be8c;
   --syntax-number: #b48ead;
-  --syntax-doc: #4c566a;
+  --syntax-doc: var(--syntax-comment);
+  --syntax-doc-tag: #8fbcbb;
   --selection: #434c5e;
   --line-highlight: #3b4252;
 }`;

const CONTRAST_PATCH = `@@ -4,9 +4,13 @@ import { themes } from '../themes/index.js';
 
 const MIN_RATIO = 4.5;
 
-for (const theme of themes) {
-  check(theme, '--fg');
-}
+const tokens = ['--fg', '--fg-muted', '--syntax-comment'];
+for (const theme of themes)
+  for (const token of tokens) {
+    // Les commentaires comptent aussi : on les lit autant que le code.
+    check(theme, token);
+  }
 
 function check(theme, token) {
   const ratio = contrast(theme.vars[token], theme.vars['--bg']);`;

const TABLES_PATCH = `@@ -1,10 +1,34 @@
 import { Editor } from '../core/editor';
+import { Range } from '../core/range';
 
-export function insertTable(editor: Editor) {
-  editor.insertText('| | |\\n| --- | --- |\\n| | |');
+/** Tableau Markdown vide de \`rows\` lignes et \`cols\` colonnes, curseur dans la 1re cellule. */
+export function insertTable(editor: Editor, rows = 2, cols = 2) {
+  if (rows < 1 || cols < 1) return;
+  const line = (cells: string[]) => \`| \${cells.join(' | ')} |\`;
+  const empty = Array.from({ length: cols }, () => '   ');
+  const text = [
+    line(empty),
+    line(empty.map(() => '---')),
+    ...Array.from({ length: rows - 1 }, () => line(empty)),
+  ].join('\\n');
+  const start = editor.selection.start;
+  editor.insertText(text);
+  editor.select(new Range(start + 2, start + 2));
 }
+
+/** Ajoute une colonne à droite de celle du curseur. */
+export function addColumn(editor: Editor) {
+  const table = editor.tableAt(editor.selection.start);
+  if (!table) return;
+  table.rows.forEach((row, i) => row.splice(table.column + 1, 0, i === 1 ? '---' : '   '));
+  editor.replace(table.range, table.render());
+}`;

const TOOLBAR_PATCH = `@@ -42,6 +42,12 @@ export function Toolbar({ editor }: { editor: Editor }) {
       <ToolButton icon={Quote} label={t('toolbar.quote')} onClick={() => quote(editor)} />
       <ToolButton icon={Code} label={t('toolbar.code')} onClick={() => codeBlock(editor)} />
+      <ToolButton
+        icon={Table}
+        label={t('toolbar.table')}
+        onClick={() => insertTable(editor, 3, 3)}
+      />
       <Separator />
       <ToolButton icon={Undo} label={t('toolbar.undo')} onClick={() => editor.undo()} />`;

/** Fichiers de démonstration : ceux de la PR #47 (force-with-lease), sinon deux fichiers. */
function demoFiles(pr: PullRequest, provider: ProviderKind): PrFile[] {
  const file = (path: string, patch: string | null, status = 'modified'): PrFile => ({
    path,
    previousPath: null,
    status,
    additions: patch ? patch.split('\n').filter((l) => l.startsWith('+')).length : 0,
    deletions: patch ? patch.split('\n').filter((l) => l.startsWith('-')).length : 0,
    patch,
  });
  if (provider === 'gitlab')
    return [
      file('themes/nord.css', NORD_PATCH),
      file('scripts/contrast.mjs', CONTRAST_PATCH),
      file('previews/nord.png', null),
    ];
  // Azure : diff calculé en local ; la PR #121 vise des commits pas encore récupérés.
  if (provider === 'azure' && pr.number === 121)
    return [file('src/export/pdf.ts', null), file('src/export/images.ts', null, 'added')];
  if (provider === 'azure')
    return [
      file('src/editor/tables.ts', TABLES_PATCH),
      file('src/editor/Toolbar.tsx', TOOLBAR_PATCH),
    ];
  if (pr.number === 49) return [file('docs/raccourcis.md', DOCS_PATCH)];
  if (pr.number === 47)
    return [
      file('crates/gitsune-core/src/remote.rs', REMOTE_PATCH),
      file('crates/gitsune-core/src/tests.rs', TESTS_PATCH),
      file('src/lib/actions.ts', ACTIONS_PATCH),
      file('src/i18n/locales/fr/repo.ts', LOCALE_PATCH),
      file('docs/captures/force-push.png', null, 'added'),
      // Trop gros pour l'hébergeur : pas de patch, diff calculé à la demande dans la copie.
      { ...file('package-lock.json', null), additions: 1840, deletions: 1215 },
    ];
  return [
    file('crates/gitsune-core/src/remote.rs', REMOTE_PATCH),
    file('src/lib/actions.ts', ACTIONS_PATCH),
  ];
}

const comment = (author: string, body: string, ago: number): PrComment => ({
  id: `C_${++serial}`,
  author,
  authorAvatar: null,
  body,
  createdAt: now() - ago,
  url: null,
});

function demoThreads(files: PrFile[], pr: PullRequest, provider: ProviderKind): PrThread[] {
  const remote = files.find((f) => f.path.endsWith('remote.rs'));
  const thread = (
    path: string,
    line: number,
    comments: PrComment[],
    resolved = false,
  ): PrThread => ({
    id: `T_${++serial}`,
    path,
    line,
    startLine: null,
    originalLine: line,
    side: 'right',
    outdated: false,
    resolved,
    canResolve: true,
    canReply: true,
    comments,
  });
  const patchOf = (path: string) => files.find((f) => f.path === path)?.patch ?? '';
  // Discussion générale (GitLab) : pas d'emplacement, affichée dans la conversation.
  const general = (comments: PrComment[]): PrThread => ({
    ...thread('', 0, comments),
    line: null,
    originalLine: null,
  });
  if (provider === 'gitlab' && pr.number === 9) {
    const nord = patchOf('themes/nord.css');
    return [
      thread('themes/nord.css', rightLine(nord, '--syntax-comment: #7b88a1'), [
        comment(
          'nadia.benali',
          'Avec l’italique en plus, le contraste à 4,6:1 suffit ; mais `#7b88a1` tranche un peu avec `--fg-muted`. Tu as essayé `#8a94a8` ?',
          3 * 3600,
        ),
      ]),
      thread(
        'themes/nord.css',
        rightLine(nord, '--syntax-doc: var(--syntax-comment)'),
        [
          comment('nadia.benali', 'Bien vu, les commentaires de doc suivent maintenant.', 3 * 3600),
          comment(pr.author, 'Merci !', 2.5 * 3600),
        ],
        true,
      ),
      general([
        comment(
          'camille.rousseau',
          'Pensez à régénérer les aperçus (`npm run previews`) avant la fusion, l’image de Nord date d’avant ce changement.',
          5 * 3600,
        ),
        comment(pr.author, 'C’est fait, l’image est dans le dernier commit.', 4.5 * 3600),
      ]),
    ];
  }
  if (provider === 'azure' && pr.number === 118) {
    const tables = patchOf('src/editor/tables.ts');
    return [
      thread('src/editor/tables.ts', rightLine(tables, 'if (rows < 1 || cols < 1) return;'), [
        comment(
          'Thomas Girard',
          'On ne devrait pas plutôt borner à 1 que ne rien faire ? Le bouton de la barre passe toujours 3×3, mais l’API publique non.',
          26 * 3600,
        ),
      ]),
    ];
  }
  if (!remote?.patch || pr.number === 49 || provider !== 'github') return [];
  return [
    thread(remote.path, rightLine(remote.patch, 'actual != expected'), [
      comment(
        'nadia-benali',
        'Si la branche n’existe pas encore sur le serveur, `actual` vaut `None` : la poussée passe sans vérification. C’est voulu ?',
        5 * 3600,
      ),
      comment(
        pr.author,
        'Oui : une nouvelle branche ne peut rien écraser. Je l’ajoute en commentaire.',
        4 * 3600,
      ),
    ]),
    thread(
      remote.path,
      rightLine(remote.patch, 'Équivalent de --force-with-lease'),
      [comment('nadia-benali', 'Merci pour le commentaire, c’est plus clair ainsi.', 6 * 3600)],
      true,
    ),
  ];
}

function demoEvents(pr: PullRequest, provider: ProviderKind): PrEvent[] {
  const event = (
    author: string,
    body: string,
    ago: number,
    state: ReviewState | null = null,
  ): PrEvent => ({
    id: `E_${++serial}`,
    kind: state ? 'review' : 'comment',
    author,
    authorAvatar: null,
    body,
    state,
    createdAt: now() - ago,
    url: null,
  });
  if (provider === 'gitlab')
    return pr.number === 9 ? [event('camille.rousseau', '', 5.2 * 3600, 'approved')] : [];
  if (provider === 'azure')
    return pr.number === 121
      ? [
          event('Inès Morel', '', 8 * 3600, 'approved'),
          event('MrBiggleux', '', 7 * 3600, 'approved'),
        ]
      : [
          event(
            'MrBiggleux',
            'Je regarde le reste demain ; il manque un test pour `addColumn`.',
            30 * 3600,
          ),
        ];
  if (pr.number === 49)
    return [event('MrBiggleux', 'Super, merci ! Les raccourcis macOS sont-ils à jour ?', 7200)];
  return [
    event(
      'nadia-benali',
      'Bonne idée de calquer le comportement sur `--force-with-lease`. Deux questions dans le diff.',
      5.5 * 3600,
      'commented',
    ),
    event(pr.author, 'J’ai répondu dans les fils ; le test couvre le cas de la course.', 3600),
  ];
}

const DESCRIPTIONS: Record<number, string> = {
  47: `La poussée forcée écrasait la branche distante même si quelqu'un avait poussé entre-temps.

Elle se comporte désormais comme \`git push --force-with-lease\` : refusée si la branche distante a bougé depuis le dernier fetch (erreur \`StaleLease\`, message clair).

- moteur : vérification avant l'envoi ;
- interface : le message de confirmation nomme la branche distante ;
- test de bout en bout avec deux clones.

Closes #44`,
  49: 'Première version du guide des raccourcis, à relire surtout pour macOS.',
  9: `Les commentaires du thème Nord étaient illisibles sur fond sombre (2,1:1).

- \`--syntax-comment\` passe à 4,6:1 et en italique ;
- les commentaires de doc suivent la même couleur ;
- le script de contraste vérifie aussi les commentaires.

Closes #6`,
  118: `Insertion d'un tableau Markdown depuis la barre d'outils (3×3 par défaut), curseur placé dans la première cellule, et ajout de colonne.

Work item : #2041`,
  121: `Les images des notes n'apparaissaient pas dans l'export PDF quand leur chemin était relatif.`,
};

/** Détail d'une PR de démonstration (créé au premier accès, puis gardé). */
export function demoPrDetail(
  path: string,
  pr: PullRequest,
  viewer: string,
  provider: ProviderKind = 'github',
): PrDetail {
  const existing = details.get(key(path, pr.number));
  if (existing) return existing;
  // GitHub tient l'état « vu » des fichiers : un fichier déjà vu sur la PR #47.
  const files = demoFiles(pr, provider).map((file) =>
    provider === 'github'
      ? {
          ...file,
          viewed: file.path.endsWith('/repo.ts') ? ('viewed' as const) : ('unviewed' as const),
        }
      : file,
  );
  const own = pr.author === viewer;
  const detail: PrDetail = {
    id: pr.id,
    number: pr.number,
    title: pr.title,
    body:
      DESCRIPTIONS[pr.number] ??
      `${pr.title}.\n\nDescription de démonstration : la vraie vient de l'hébergeur.`,
    url: pr.url,
    author: pr.author,
    authorAvatar: pr.authorAvatar,
    state: pr.state,
    draft: pr.draft,
    sourceBranch: pr.sourceBranch,
    targetBranch: pr.targetBranch,
    headSha: `${pr.number}`.padEnd(40, 'a'),
    baseSha: provider === 'azure' && pr.number === 121 ? '' : `${pr.number}`.padEnd(40, 'b'),
    viewer,
    viewerIsAuthor: own,
    review: pr.review,
    reviewers: pr.reviewers.map((r) => ({ ...r })),
    files,
    truncated: false,
    // Azure : sans les commits de la PR en local, pas de diff (comme le moteur).
    missingCommits: provider === 'azure' && files.every((f) => f.patch === null),
    events: demoEvents(pr, provider),
    threads: demoThreads(files, pr, provider),
    features: {
      lineComments: true,
      approve: !own,
      // GitLab n'a pas de « demander des modifications » dans son API.
      requestChanges: !own && provider !== 'gitlab',
      resolveThreads: true,
      viewedSync: provider === 'github',
    },
  };
  details.set(key(path, pr.number), detail);
  return detail;
}

/** Décision d'une revue envoyée en démo, reportée sur la liste des PR. */
export function demoReviewOf(path: string, number: number) {
  const detail = details.get(key(path, number));
  return detail ? { review: detail.review, reviewers: detail.reviewers } : null;
}

const STATE: Record<ReviewSubmission['event'], ReviewState> = {
  comment: 'commented',
  approve: 'approved',
  'request-changes': 'changes-requested',
};

export function submitDemoReview(
  detail: PrDetail,
  review: ReviewSubmission,
  viewer: string,
): string | null {
  if (review.event !== 'comment' && detail.viewerIsAuthor) return 'ownPullRequest';
  if (review.event === 'request-changes' && !review.body.trim()) return 'emptyMessage';
  const state = STATE[review.event];
  const threads = review.comments.map((c: NewReviewComment): PrThread => ({
    id: `T_${++serial}`,
    path: c.path,
    line: c.line,
    startLine: c.startLine ?? null,
    originalLine: c.line,
    side: c.side,
    outdated: false,
    resolved: false,
    canResolve: true,
    canReply: true,
    comments: [comment(viewer, c.body, 0)],
  }));
  detail.threads = [...detail.threads, ...threads];
  if (review.body.trim() || review.event !== 'comment')
    detail.events = [
      ...detail.events,
      {
        id: `E_${++serial}`,
        kind: 'review',
        author: viewer,
        authorAvatar: null,
        body: review.body,
        state,
        createdAt: now(),
        url: null,
      },
    ];
  const reviewers: Reviewer[] = detail.reviewers.filter((r) => r.name !== viewer);
  reviewers.unshift({ name: viewer, avatarUrl: null, state });
  detail.reviewers = reviewers;
  detail.review =
    review.event === 'comment' ? (detail.review === 'none' ? 'commented' : detail.review) : state;
  return null;
}

/** Fil de discussion et PR qui le contient. */
export function demoThread(threadId: string) {
  for (const detail of details.values()) {
    const thread = detail.threads.find((t) => t.id === threadId);
    if (thread) return { detail, thread };
  }
  return null;
}

export function replyDemo(threadId: string, body: string, viewer: string): PrComment | null {
  const found = demoThread(threadId);
  if (!found) return null;
  const reply = comment(viewer, body, 0);
  found.thread.comments = [...found.thread.comments, reply];
  found.detail.threads = found.detail.threads.map((t) =>
    t.id === threadId ? { ...found.thread } : t,
  );
  return reply;
}

/**
 * Diff d'un fichier trop gros pour l'hébergeur, « calculé dans la copie » : `undefined` si
 * les commits manquent, `null` pour un fichier binaire.
 */
export function demoFilePatch(base: string, head: string, file: string): string | null | undefined {
  const detail = [...details.values()].find((d) => d.headSha === head && d.baseSha === base);
  if (!detail || detail.missingCommits) return undefined;
  if (file !== 'package-lock.json') return null;
  // Dépendances mises à jour : versions et empreintes, sur des centaines de blocs.
  const hunks: string[] = [];
  let line = 1;
  for (let i = 0; i < 300; i++) {
    const name = `node_modules/demo-paquet-${i}`;
    const lines = [
      `     "${name}": {`,
      `-      "version": "1.${i % 9}.${i % 7}",`,
      `+      "version": "1.${(i % 9) + 1}.0",`,
      `-      "integrity": "sha512-${(i * 7919).toString(36).padEnd(12, 'x')}",`,
      `+      "integrity": "sha512-${(i * 104729).toString(36).padEnd(12, 'y')}",`,
      `       "dev": true`,
    ];
    hunks.push(`@@ -${line},4 +${line},4 @@`, ...lines);
    line += 9;
  }
  return hunks.join('\n');
}

/** Fichier marqué « vu » (GitHub de démo) ; faux si la PR est inconnue. */
export function setDemoViewed(prId: string, file: string, viewed: boolean): boolean {
  const detail = [...details.values()].find((d) => d.id === prId);
  if (!detail) return false;
  detail.files = detail.files.map((f) =>
    f.path === file ? { ...f, viewed: viewed ? 'viewed' : 'unviewed' } : f,
  );
  return true;
}

export function resolveDemo(threadId: string, resolved: boolean): boolean | null {
  const found = demoThread(threadId);
  if (!found) return null;
  found.detail.threads = found.detail.threads.map((t) =>
    t.id === threadId ? { ...t, resolved } : t,
  );
  return resolved;
}

export function commentDemo(detail: PrDetail, body: string, viewer: string): PrEvent {
  const event: PrEvent = {
    id: `E_${++serial}`,
    kind: 'comment',
    author: viewer,
    authorAvatar: null,
    body,
    state: null,
    createdAt: now(),
    url: null,
  };
  detail.events = [...detail.events, event];
  return event;
}

/** Revue IA de démonstration : remarques visant de vraies lignes des patchs reçus. */
export function demoAiPrReview(files: { path: string; patch: string | null }[]): string {
  const findings: object[] = [];
  const at = (needle: string) => {
    const file = files.find((f) => f.patch?.includes(needle));
    return file?.patch ? { path: file.path, line: rightLine(file.patch, needle) } : null;
  };
  const log = at('log::info!');
  if (log)
    findings.push({
      ...log,
      side: 'right',
      severity: 'warning',
      body: '`{actual:?}` écrit `Some(…)` dans le journal, et ce journal peut être joint à un signalement : préférez l’identifiant court du commit (`actual.map(short)`).',
    });
  const updated = at('let mut updated = false;');
  if (updated)
    findings.push({
      ...updated,
      side: 'right',
      severity: 'suggestion',
      body: '`updated` n’est jamais lu dans ce diff : à retirer, ou à utiliser pour mettre à jour la branche suivie après l’envoi.',
    });
  const lease = at('actual != expected');
  if (lease)
    findings.push({
      ...lease,
      side: 'right',
      severity: 'blocking',
      body: 'Sans fetch récent, `expected` peut être en retard alors que la branche distante a seulement avancé de commits déjà intégrés localement : la poussée est refusée à tort. Vérifiez plutôt que `expected` est un ancêtre de `local`, ou proposez un fetch avant de réessayer.',
    });
  return JSON.stringify(
    {
      summary:
        'La poussée forcée protégée est une vraie amélioration et le test de bout en bout couvre la course entre deux clones. Un cas de refus à tort reste à traiter avant la fusion ; le reste est mineur.',
      findings,
    },
    null,
    1,
  );
}
