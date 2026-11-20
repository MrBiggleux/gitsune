import { beforeAll, describe, expect, it } from 'vitest';
import { pendingUpdate, updateBranchName } from '../../store/repoSources';
import { planRequests } from '../deployRules';
import { findBlocks } from '../managedBlocks';
import { demoBackend as b, demoTuning } from './demo';
import { DEMO_ROOT } from './demoData';

const GITSUNE = `${DEMO_ROOT}/gitsune`;
const NOTYLUS = `${DEMO_ROOT}/notylus-web`;

beforeAll(() => {
  demoTuning.latency = 0;
});

describe('sources partagées déployées dans un dépôt (démo)', () => {
  it('le dépôt gitsune propose une mise à jour, avec un conflit sur AGENTS.md', async () => {
    const info = await b.repoSources(GITSUNE);
    const byItem = Object.fromEntries(info.deployments.map((d) => [d.item, d]));
    expect(byItem['revue-de-code']).toMatchObject({ status: 'update-available', mode: 'shared' });
    expect(byItem.release).toMatchObject({ status: 'up-to-date', mode: 'local', link: 'copy' });
    expect(byItem.conventions).toMatchObject({ status: 'modified', update: true });
    const update = pendingUpdate(info)!;
    expect(update.items).toHaveLength(2);
    expect(update.conflicts).toBe(1);
    expect(updateBranchName(update.label)).toMatch(/^chore\/gitsune-sources-v\d/);
  });

  it('appliquer met à jour la skill partagée et laisse le bloc modifié en conflit', async () => {
    const info = await b.repoSources(GITSUNE);
    const report = await b.updateRepoDeployments(GITSUNE, null, false);
    expect(report.applied.map((k) => k.item)).toEqual(['revue-de-code']);
    expect(report.conflicts.map((k) => k.item)).toEqual(['conventions']);
    const skill = info.deployments.find((d) => d.item === 'revue-de-code')!;
    expect(await b.readRepoFile(GITSUNE, `${skill.path}/SKILL.md`)).toContain(
      skill.availableLabel!,
    );
    const status = await b.status(GITSUNE);
    expect(status.unstaged.some((f) => f.path === `${skill.path}/SKILL.md`)).toBe(true);

    // Diff du bloc, puis « Prendre la nouvelle version » : seul le bloc change.
    const key = info.deployments.find((d) => d.item === 'conventions')!;
    const [diff] = await b.repoDeploymentConflict(GITSUNE, key);
    expect(diff.local).toContain('traductions serbes');
    expect(diff.incoming).not.toContain('traductions serbes');
    const after = await b.resolveRepoDeployment(GITSUNE, key, false);
    expect(after.deployments.find((d) => d.item === 'conventions')!.status).toBe('up-to-date');
    const agents = await b.readRepoFile(GITSUNE, 'AGENTS.md');
    expect(findBlocks(agents)).toHaveLength(1);
    expect(pendingUpdate(after)).toBeNull();
  });

  it('déploie un bloc géré puis le retire sans toucher au reste du fichier', async () => {
    const before = await b.readRepoFile(NOTYLUS, 'AGENTS.md').catch(() => '');
    const input = {
      sourceId: 'equipe-skills-1a2b3c',
      kind: 'instruction' as const,
      item: 'securite',
      target: 'agents-md' as const,
      mode: 'shared' as const,
    };
    const info = await b.deployToRepo(NOTYLUS, input);
    expect(info.deployments.filter((d) => d.item === 'securite')).toHaveLength(1);
    const text = await b.readRepoFile(NOTYLUS, 'AGENTS.md');
    expect(text).toContain('<!-- gitsune:begin equipe-skills/securite@');
    await expect(b.deployToRepo(NOTYLUS, input)).rejects.toMatchObject({ code: 'alreadyExists' });
    await b.removeRepoDeployment(NOTYLUS, input);
    const left = await b.readRepoFile(NOTYLUS, 'AGENTS.md');
    expect(left).not.toContain('gitsune:begin');
    if (before) expect(left).toBe(before);
  });
});

describe('règle de déploiement de l’espace de démonstration', () => {
  const PLAYGROUND = `${DEMO_ROOT}/experiences/rust-playground`;

  it('la skill de la règle est posée partout, sauf dans le dépôt ajouté plus tard', async () => {
    const [rule] = await b.deployRules();
    expect(rule).toMatchObject({ root: DEMO_ROOT, items: [{ item: 'revue-de-code' }] });
    const scan = await b.scanWorkspace(DEMO_ROOT);
    const repos = scan.repos.map((r) => r.path);
    expect(repos).toContain(PLAYGROUND);
    const gitsune = await b.repoSources(GITSUNE);
    expect(gitsune.deployments.find((d) => d.item === 'revue-de-code')?.byRule).toBe(true);
    const plan = await b.deployPlan(
      rule.sourceId,
      planRequests([rule], rule.sourceId, { [DEMO_ROOT]: repos }),
    );
    const busy = plan.filter((p) => p.add.length || p.remove.length).map((p) => p.path);
    expect(busy).toEqual([PLAYGROUND]);
  });

  it('tout décocher garde la règle et retire des dépôts ce qu’elle avait posé', async () => {
    const [rule] = await b.deployRules();
    const rules = await b.setDeployRule({ ...rule, items: [] });
    const kept = rules.find((r) => r.sourceId === rule.sourceId && r.root === rule.root);
    expect(kept?.items).toEqual([]);
    const scan = await b.scanWorkspace(DEMO_ROOT);
    const plan = await b.deployPlan(
      rule.sourceId,
      planRequests(rules, rule.sourceId, { [DEMO_ROOT]: scan.repos.map((r) => r.path) }),
    );
    const removed = plan.find((p) => p.path === GITSUNE)?.remove.map((r) => r.item);
    expect(removed).toContain('revue-de-code');
    await b.setDeployRule(rule);
  });

  it('un dépôt cloné dans l’espace attend la règle', async () => {
    const path = await b.clone(
      { url: 'https://example.com/contoso/nouveau.git', parent: DEMO_ROOT, name: 'nouveau' },
      'op-test',
    );
    const rule = (await b.deployRules())[0];
    const [plan] = await b.deployPlan(
      rule.sourceId,
      planRequests([rule], rule.sourceId, {}).map((r) => ({ ...r, path })),
    );
    expect(plan.add.map((a) => a.item)).toEqual(['revue-de-code']);
  });
});
