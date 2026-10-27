import { beforeAll, describe, expect, it } from 'vitest';
import { demoBackend as b, demoTuning } from './demo';
import { DEMO_ROOT } from './demoData';

beforeAll(() => {
  demoTuning.latency = 0;
});

describe('démo : mon travail', () => {
  it('branches à pousser des dépôts récents, dépôt disparu signalé', async () => {
    const work = await b.myWork([`${DEMO_ROOT}/gitsune`, `${DEMO_ROOT}/disparu`], []);
    expect(work[1].missing).toBe(true);
    const develop = work[0].branches.find((w) => w.name === 'develop');
    expect(develop).toMatchObject({ current: true, ahead: 2 });
    expect(work[0].branches[0].current).toBe(true);
  });

  it('pull requests par compte, les miennes et celles à relire', async () => {
    const prs = await b.myPullRequests();
    const perso = prs.find((p) => p.accountId === 'acc-perso')!;
    expect(perso.authored.every((pr) => pr.author === 'MrBiggleux')).toBe(true);
    expect(perso.authored[0].repo).toBe('MrBiggleux/gitsune');
    const work = prs.find((p) => p.accountId === 'acc-travail')!;
    expect(work.reviewRequested.length).toBeGreaterThan(0);
    expect(work.reviewRequested.every((pr) => pr.repo.startsWith('contoso/'))).toBe(true);
  });
});
