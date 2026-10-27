import { beforeAll, describe, expect, it } from 'vitest';
import { demoBackend as b, demoTuning } from './demo';
import { DEMO_ROOT } from './demoData';
import type { DiffTarget, FileDiff, LineRef } from '../types';

const GITSUNE = `${DEMO_ROOT}/gitsune`;
const FILE = 'src/components/CommitGraph.tsx';
const target = (staged: boolean): DiffTarget => ({ kind: 'workdir', path: FILE, staged });

beforeAll(() => {
  demoTuning.latency = 0;
});

/** Lignes modifiées d'un diff, dans l'ordre affiché. */
const changed = (d: FileDiff) =>
  d.hunks.flatMap((h, hunk) =>
    h.lines.flatMap((l, line) =>
      l.kind === 'add' || l.kind === 'del' ? [{ ref: { hunk, line } as LineRef, line: l }] : [],
    ),
  );

describe('démo : indexation ligne par ligne', () => {
  it('les lignes choisies passent dans l’index, les autres restent', async () => {
    const before = changed(await b.diff(GITSUNE, target(false)));
    const picked = before.slice(0, 3);
    await b.stageLines(
      GITSUNE,
      FILE,
      false,
      picked.map((p) => p.ref),
    );
    const unstaged = changed(await b.diff(GITSUNE, target(false))).map((c) => c.line.text);
    const staged = changed(await b.diff(GITSUNE, target(true))).map((c) => c.line.text);
    expect(unstaged.length).toBe(before.length - 3);
    for (const p of picked) expect(staged).toContain(p.line.text);
  });
});
