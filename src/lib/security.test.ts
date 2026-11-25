import { describe, expect, it } from 'vitest';
import {
  DEMO_DEPENDABOT,
  DEMO_SARIF,
  demoCodeScanning,
  demoDependencyReview,
} from './backend/demoSecurity';
import {
  compareAlerts,
  countBySeverity,
  fromDependencyChange,
  fromCodeScanning,
  fromSarif,
  fromSecurityAlert,
  groupProblems,
  marksOf,
  openPullOf,
  referenceOf,
  repoRelative,
} from './security';
import type { PullRequest } from './types';

describe('vue Sécurité', () => {
  it('alertes introduites et corrigées par la branche', () => {
    const pr = 'refs/pull/42/merge';
    expect(compareAlerts(demoCodeScanning(pr)!, undefined, [])).toBeNull();
    const comparison = compareAlerts(
      demoCodeScanning(pr)!,
      demoCodeScanning(null)!,
      demoCodeScanning(pr, 'fixed')!,
    )!;
    expect([...comparison.introduced]).toEqual([21]);
    expect(comparison.fixed.map((a) => a.number)).toEqual([9]);
    // Corrigée sur la branche mais déjà fermée sur la branche par défaut : pas comptée.
    const closed = demoCodeScanning(null)!.filter((a) => a.number !== 9);
    expect(
      compareAlerts(demoCodeScanning(pr)!, closed, demoCodeScanning(pr, 'fixed')!)!.fixed,
    ).toEqual([]);
    expect(fromCodeScanning(comparison.fixed[0], 'fixed').status).toBe('fixed');
  });

  it('dépendances changées par la branche', () => {
    const problems = demoDependencyReview().changes.map(fromDependencyChange);
    expect(problems[0]).toMatchObject({
      key: 'review:0',
      severity: 'high',
      title: 'lodash.merge 4.6.1',
      status: 'added',
      manifest: 'package-lock.json',
      url: 'https://github.com/advisories/GHSA-4w2v-q235-vp99',
    });
    expect(problems[0].advisories[0].id).toBe('GHSA-4w2v-q235-vp99');
    expect(problems[1]).toMatchObject({ severity: 'note', status: 'added', advisories: [] });
    expect(problems[3].status).toBe('removed');
  });

  it('alertes GitHub et résultats SARIF dans un même modèle', () => {
    const code = demoCodeScanning(null)!.map((a) => fromCodeScanning(a));
    expect(code[0]).toMatchObject({
      key: 'code:14',
      severity: 'high',
      rule: 'js/xss-through-dom',
      place: { path: 'src/components/CommitGraph.tsx', line: 84 },
      number: 14,
    });
    const dependabot = DEMO_DEPENDABOT.map(fromSecurityAlert);
    expect(dependabot[0]).toMatchObject({
      key: 'dependabot:31',
      manifest: 'package-lock.json',
      place: null,
    });
    const sarif = fromSarif(DEMO_SARIF);
    expect(sarif).toHaveLength(2);
    expect(sarif[0].title).toBe('Requête SQL construite depuis une entrée utilisateur');
    expect(sarif[0].flows[0].map((s) => s.line)).toEqual([120, 22, 40]);
  });

  it('résultats supprimés écartés', () => {
    const report = {
      ...DEMO_SARIF,
      findings: DEMO_SARIF.findings.map((f, i) => ({ ...f, suppressed: i === 0 })),
    };
    expect(fromSarif(report).map((p) => p.rule)).toEqual(['cs/hardcoded-credentials']);
  });

  it('regroupement et comptes, du plus grave au plus léger', () => {
    // Branche par défaut et alerte introduite par la PR : les quatre sévérités.
    const introduced = demoCodeScanning('refs/pull/7/merge')!.filter((a) => a.number === 21);
    const problems = [...demoCodeScanning(null)!, ...introduced].map((a) => fromCodeScanning(a));
    const bySeverity = groupProblems(problems, 'severity');
    expect(bySeverity.map((g) => g.label)).toEqual(['critical', 'high', 'medium', 'low']);
    const byFile = groupProblems(problems, 'file');
    // Le fichier qui a l'alerte la plus grave d'abord.
    expect(byFile[0].label).toBe('src/lib/graph.ts');
    expect(byFile[0].problems.map((p) => p.severity)).toEqual(['critical', 'medium']);
    expect(countBySeverity(problems)).toEqual({ critical: 1, high: 1, medium: 1, low: 1, note: 0 });
  });

  it('marqueurs d’un fichier par ligne, du plus grave au plus léger', () => {
    const problems = [
      ...demoCodeScanning('refs/pull/7/merge')!.map((a) => fromCodeScanning(a)),
      ...fromSarif(DEMO_SARIF),
    ];
    const marks = marksOf(problems, 'src/lib/graph.ts', '/home/me/gitsune');
    expect([...marks.keys()].sort((a, b) => a - b)).toEqual([40, 58]);
    expect(marks.get(58)![0].key).toBe('code:21');
    expect(marksOf(problems, 'src/absent.ts', '/home/me/gitsune').size).toBe(0);
  });

  it('chemins des résultats ramenés au dépôt', () => {
    expect(repoRelative('src/a.ts', '/home/me/gitsune')).toBe('src/a.ts');
    expect(repoRelative('./src/a.ts', '/home/me/gitsune')).toBe('src/a.ts');
    expect(repoRelative('/home/me/gitsune/src/a.ts', '/home/me/gitsune/')).toBe('src/a.ts');
    expect(repoRelative('C:\\Appli.net\\MY\\gitsune\\src\\a.ts', 'C:/Appli.net/MY/gitsune')).toBe(
      'src/a.ts',
    );
    // Produit en CI, sur une autre machine : d'après le nom du dossier du dépôt.
    expect(repoRelative('D:/a/1/s/gitsune/src/a.ts', 'C:/Appli.net/MY/gitsune')).toBe('src/a.ts');
    expect(repoRelative('/opt/other/src/a.ts', '/home/me/gitsune')).toBeNull();
  });

  it('référence analysée selon la portée', () => {
    const pr = (number: number, sourceBranch: string, state: PullRequest['state'], updatedAt = 1) =>
      ({ number, sourceBranch, state, updatedAt }) as PullRequest;
    const prs = [
      pr(3, 'feature/x', 'closed', 9),
      pr(7, 'feature/x', 'open', 2),
      pr(8, 'other', 'open'),
    ];
    expect(openPullOf(prs, 'feature/x')?.number).toBe(7);
    expect(openPullOf(prs, 'main')).toBeNull();
    expect(referenceOf('branch', 'feature/x', 7)).toBe('refs/heads/feature/x');
    expect(referenceOf('pr', 'feature/x', 7)).toBe('refs/pull/7/merge');
    expect(referenceOf('pr', 'feature/x', null)).toBeNull();
    expect(referenceOf('default', 'feature/x', 7)).toBeNull();
  });
});
