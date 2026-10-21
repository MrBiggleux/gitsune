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
