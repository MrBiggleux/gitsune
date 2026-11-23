import { beforeAll, describe, expect, it } from 'vitest';
import { demoBackend as b, demoTuning } from './demo';
import { DEMO_ROOT } from './demoData';

const GITSUNE = `${DEMO_ROOT}/gitsune`;
const NOTYLUS = `${DEMO_ROOT}/notylus-web`;

beforeAll(() => {
  demoTuning.latency = 0;
});

describe('moteur de démonstration', () => {
  it('log topologique : chaque parent après ses enfants, pagination', async () => {
    const all = await b.log(GITSUNE, { skip: 0, limit: 10_000, includeStashes: true });
    expect(all.commits.length).toBeGreaterThan(250);
    expect(all.hasMore).toBe(false);
    const rank = new Map(all.commits.map((c, i) => [c.id, i]));
    for (const c of all.commits) {
      for (const p of c.parents) expect(rank.get(p)).toBeGreaterThan(rank.get(c.id)!);
    }
    const page = await b.log(GITSUNE, { skip: 10, limit: 20 });
    expect(page.hasMore).toBe(true);
    expect(page.commits[0].id).toBe(
      (await b.log(GITSUNE, { skip: 0, limit: 10_000 })).commits[10].id,
    );
  });

  it('état initial de gitsune : develop en avance de 2, en retard de 1', async () => {
    const info = await b.openRepo(GITSUNE);
    expect(info.head).toMatchObject({
      branch: 'develop',
      upstream: 'origin/develop',
      ahead: 2,
      behind: 1,
    });
    const refs = await b.refs(GITSUNE);
    expect(refs.filter((r) => r.isHead).map((r) => r.shorthand)).toEqual(['develop']);
    expect(refs.some((r) => r.kind === 'tag' && r.shorthand.startsWith('v0.'))).toBe(true);
    expect(refs.some((r) => r.shorthand === 'origin/feature/pr-checks')).toBe(true);
  });

  it('indexation partielle puis commit', async () => {
    const before = await b.status(GITSUNE);
    expect(before.staged.map((f) => f.path)).toContain('src/components/CommitGraph.tsx');
    expect(before.unstaged.map((f) => f.path)).toContain('src/components/CommitGraph.tsx');
    await b.stage(GITSUNE, ['src/styles/app.css']);
    await b.stageHunk(GITSUNE, 'src/components/CommitGraph.tsx', 0, false);
    const diff = await b.diff(GITSUNE, {
      kind: 'workdir',
      path: 'src/styles/app.css',
      staged: true,
    });
    expect(diff.hunks.length).toBeGreaterThan(0);
    const head = (await b.openRepo(GITSUNE)).head.commit;
    const id = await b.commit(GITSUNE, 'feat: test', false);
    const after = await b.openRepo(GITSUNE);
    expect(after.head.commit).toBe(id);
    expect((await b.commitDetail(GITSUNE, id)).parents).toEqual([head]);
    const status = await b.status(GITSUNE);
    expect(status.staged).toEqual([]);
    expect(status.unstaged.map((f) => f.path)).toContain('notes/todo.md');
    expect(status.unstaged.find((f) => f.path === 'notes/todo.md')?.status).toBe('untracked');
  });

  it('fusion avec conflits : résolution puis continuation', async () => {
    const info = await b.openRepo(NOTYLUS);
    expect(info.state).toBe('merge');
    const conflicts = await b.conflicts(NOTYLUS);
    expect(conflicts.map((c) => c.path)).toEqual(['src/editor/Toolbar.tsx', 'src/i18n/fr.json']);
    expect(conflicts[1].current).toContain('||||||| base');
    await expect(b.continueOperation(NOTYLUS, null)).rejects.toMatchObject({ code: 'conflicts' });
    await b.resolveWith(NOTYLUS, 'src/editor/Toolbar.tsx', 'theirs');
    await b.resolveConflict(NOTYLUS, 'src/i18n/fr.json', conflicts[1].ours!);
    expect(await b.conflicts(NOTYLUS)).toEqual([]);
    expect(await b.continueOperation(NOTYLUS, null)).toBe('done');
    const after = await b.openRepo(NOTYLUS);
    expect(after.state).toBe('clean');
    const merge = await b.commitDetail(NOTYLUS, after.head.commit!);
    expect(merge.parents).toHaveLength(2);
    expect(merge.summary).toBe("Merge branch 'feature/editeur-tables'");
  });

  it('fusion d’une branche « conflict » puis annulation', async () => {
    await b.stashSave(GITSUNE, 'avant test', true);
    expect(await b.merge(GITSUNE, 'experiment/conflict-demo', { noFastForward: false })).toBe(
      'conflicts',
    );
    expect((await b.openRepo(GITSUNE)).conflicts).toBe(1);
    await b.abortOperation(GITSUNE);
    expect((await b.openRepo(GITSUNE)).state).toBe('clean');
    expect(await b.stashApply(GITSUNE, 0, true)).toBe('merged');
    expect((await b.status(GITSUNE)).unstaged.length).toBeGreaterThan(0);
  });

  it('stash : contenu annoncé, modifications conservées sur demande', async () => {
    const before = await b.status(GITSUNE);
    const kept = await b.stashSave(GITSUNE, 'copie', true, true);
    expect(kept.kept).toBe(true);
    expect(kept.files + kept.untracked).toBeGreaterThan(0);
    expect(await b.status(GITSUNE)).toEqual(before);
    await b.stashDrop(GITSUNE, 0);
    const done = await b.stashSave(GITSUNE, 'tout', true);
    expect(done.kept).toBe(false);
    expect(done.remainingCount).toBe(0);
    expect((await b.status(GITSUNE)).unstaged).toHaveLength(0);
    expect(await b.stashApply(GITSUNE, 0, true)).toBe('merged');
  });

  it('activité cohérente avec le log', async () => {
    const days = 400;
    const stats = await b.activity(
      [GITSUNE, NOTYLUS],
      ['25501848+MRBIGGLEUX@users.noreply.github.com'],
      days,
    );
    expect(stats.days).toHaveLength(days);
    expect(stats.total).toBe(stats.days.reduce((s, d) => s + d.count, 0));
    expect(stats.total).toBe(stats.repos.reduce((s, r) => s + r.count, 0));
    expect(stats.repos[0].name).toBe('gitsune');
    const everyone = await b.activity([GITSUNE], [], days);
    expect(everyone.total).toBeGreaterThan(stats.repos[0].count);
  });

  it('pull requests selon l’hébergeur', async () => {
    const gh = await b.pullRequests(GITSUNE);
    expect(gh.supported).toBe(true);
    expect(new Set(gh.items.map((p) => p.review))).toEqual(
      new Set(['approved', 'changes-requested', 'review-required', 'commented', 'none']),
    );
    const generic = await b.pullRequests(`${DEMO_ROOT}/dotfiles`);
    expect(generic.supported).toBe(false);
  });
});

describe('paramètres du dépôt (démo)', () => {
  it('branches masquées : hors du log, sauf la branche courante', async () => {
    const all = await b.log(GITSUNE, { skip: 0, limit: 10_000 });
    const hidden = await b.log(GITSUNE, { skip: 0, limit: 10_000, hidden: ['dependabot/*'] });
    const deps = (log: typeof all) =>
      log.commits.filter((c) => c.author.name === 'dependabot[bot]' && c.parents.length === 1);
    expect(hidden.commits.length).toBe(all.commits.length - 3);
    expect(deps(hidden).length).toBe(deps(all).length - 3);
  });

  it('règles communes et d’espace de travail : hiérarchie et retrait', async () => {
    const alone = await b.repoSettings(GITSUNE, []);
    // Hors espace : règles communes seulement.
    expect(alone.workspace).toBeNull();
    expect(alone.effective.hiddenBranches).toEqual([]);
    expect(alone.effective.protectedBranches).toEqual(['main', 'release/*', 'hotfix/*']);
    const info = await b.repoSettings(GITSUNE, [DEMO_ROOT]);
    expect(info.workspace?.name).toBe('projets');
    expect(info.settings.hiddenBranches).toEqual([]);
    expect(info.effective.hiddenBranches).toEqual(['dependabot/*']);
    // Une règle commune de plus s'applique aussitôt.
    const common = await b.commonRules();
    await b.setCommonRules({ ...common, hiddenBranches: ['renovate/*'] });
    const more = await b.repoSettings(GITSUNE, [DEMO_ROOT]);
    expect(more.effective.hiddenBranches).toEqual(['renovate/*', 'dependabot/*']);
    // Le dépôt s'en passe : ses propres règles seulement.
    const own = await b.setRepoInherit(GITSUNE, false, [DEMO_ROOT]);
    expect(own.effective.hiddenBranches).toEqual([]);
    expect(own.effective.protectedBranches).toEqual(['hotfix/*']);
    await b.setRepoInherit(GITSUNE, true, [DEMO_ROOT]);
    await b.setCommonRules(common);
    // Espace sans règle : retiré.
    await b.setWorkspaceRules('/ailleurs', { ...common, protectedBranches: [] });
    expect((await b.workspaceRules('/ailleurs')).protectedBranches).toEqual([]);
  });

  it('commits signés : badge du détail, et signature des nouveaux commits', async () => {
    const [head] = (await b.log(GITSUNE, { skip: 0, limit: 1 })).commits;
    expect((await b.commitDetail(GITSUNE, head.id)).signed).toBe(true);
    await b.testSigning(GITSUNE);
    const info = await b.repoSettings(GITSUNE, []);
    // Clé SSH introuvable : `signingFailed`.
    await b.setRepoSettings(
      GITSUNE,
      { ...info.settings, signing: { ...info.settings.signing, key: '/introuvable' } },
      [],
    );
    await expect(b.testSigning(GITSUNE)).rejects.toMatchObject({ code: 'signingFailed' });
    await b.setRepoSettings(GITSUNE, info.settings, []);
  });

  it('pull en avance rapide seulement : erreur si les branches ont divergé', async () => {
    // develop : 2 commits locaux et 1 distant, donc divergée.
    await expect(b.pull(GITSUNE, { rebase: false, ffOnly: true }, 'test-ff')).rejects.toMatchObject(
      { code: 'notFastForward', subject: 'origin/develop' },
    );
  });
});

describe('issues des autres hébergeurs', () => {
  const query = {
    state: 'open' as const,
    labels: [],
    assignedToMe: false,
    createdByMe: false,
    search: '',
  };

  it('GitLab : déplacer une carte change les étiquettes et l’état', async () => {
    const path = `${DEMO_ROOT}/kitsune-themes`;
    const list = await b.issues(path, undefined, query);
    expect(list.supported).toBe(true);
    expect(list.hosted?.provider).toBe('gitlab');
    const projects = await b.projects(path);
    const board = await b.projectBoard(path, projects.items[0].id);
    expect(board.statusField?.options.map((o) => o.id)).toEqual([
      'open',
      'To Do',
      'Doing',
      'Review',
      'closed',
    ]);
    const card = board.items.find((i) => i.number === 13)!;
    expect(card.status).toBe('To Do');
    await b.moveProjectItem(path, {
      projectId: board.project.id,
      itemId: card.id,
      fieldId: board.statusField!.id,
      optionId: 'closed',
    });
    const detail = await b.issueDetail(path, 13);
    expect(detail.issue.state).toBe('closed');
    expect(detail.issue.labels.map((l) => l.name)).toEqual(['thème']);
  });

  it('Azure : types d’élément, une personne assignée, tableaux d’équipe', async () => {
    const meta = await b.issueMeta(NOTYLUS);
    expect(meta.singleAssignee).toBe(true);
    expect(meta.workItemTypes).toContain('User Story');
    const created = await b.createIssue(NOTYLUS, {
      title: 'Nouvelle tâche',
      body: '',
      labels: ['export'],
      assignees: [],
      workItemType: 'Task',
    });
    expect(created.workItemType).toBe('Task');
    const projects = await b.projects(NOTYLUS);
    expect(projects.items.map((p) => p.title)).toEqual(['Stories', 'Features']);
  });

  it('Bitbucket : issues sans tableaux', async () => {
    const path = `${DEMO_ROOT}/kitsune-docs`;
    const list = await b.issues(path, undefined, query);
    expect(list.items.length).toBeGreaterThan(0);
    expect((await b.projects(path)).supported).toBe(false);
  });
});
