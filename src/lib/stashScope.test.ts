import { describe, expect, it } from 'vitest';
import { touchesUntracked } from './stashScope';
import type { FileChange } from './types';

const change = (path: string, status: FileChange['status'], directory = false): FileChange => ({
  path,
  oldPath: null,
  status,
  additions: 0,
  deletions: 0,
  binary: false,
  directory,
});

describe('portée du stash automatique', () => {
  const unstaged = [
    change('angular.json', 'modified'),
    change('.angular/', 'untracked', true),
    change('notes.txt', 'untracked'),
  ];

  it('fichier suivi en cause : pas de fichiers non suivis (le cache reste où il est)', () => {
    expect(touchesUntracked(unstaged, ['angular.json'])).toBe(false);
  });

  it('fichier non suivi en cause, seul ou dans un dossier non suivi : ils y vont', () => {
    expect(touchesUntracked(unstaged, ['angular.json', 'notes.txt'])).toBe(true);
    expect(touchesUntracked(unstaged, ['.angular/cache/a.json'])).toBe(true);
    expect(touchesUntracked(unstaged, ['.angularrc'])).toBe(false);
  });

  it('état inconnu : par prudence, oui', () => {
    expect(touchesUntracked(undefined, ['angular.json'])).toBe(true);
  });
});
