import { describe, expect, it } from 'vitest';
import { DEMO_DEPENDABOT, DEMO_SARIF, demoCodeScanning } from './backend/demoSecurity';
import {
  countBySeverity,
  fromCodeScanning,
  fromSarif,
  fromSecurityAlert,
  groupProblems,
  openPullOf,
  referenceOf,
  repoRelative,
} from './security';
import type { PullRequest } from './types';

describe('vue Sécurité', () => {
  it('alertes GitHub et résultats SARIF dans un même modèle', () => {
    const code = demoCodeScanning(null)!.map(fromCodeScanning);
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
    const problems = [...demoCodeScanning('refs/pull/7/merge')!.map(fromCodeScanning)];
    const bySeverity = groupProblems(problems, 'severity');
    expect(bySeverity.map((g) => g.label)).toEqual(['critical', 'high', 'medium', 'low']);
    const byFile = groupProblems(problems, 'file');
    // Le fichier qui a l'alerte la plus grave d'abord.
    expect(byFile[0].label).toBe('src/lib/graph.ts');
    expect(byFile[0].problems.map((p) => p.severity)).toEqual(['critical', 'medium']);
    expect(countBySeverity(problems)).toEqual({ critical: 1, high: 1, medium: 1, low: 1, note: 0 });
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
