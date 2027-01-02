import { describe, expect, it } from 'vitest';
import type { Hunk } from '../types';
import {
  highlightBudget,
  highlightHunk,
  highlightLines,
  languageOf,
  revealWhitespace,
} from './index';

const text = (tokens: { text: string }[]) => tokens.map((t) => t.text).join('');

describe('coloration syntaxique', () => {
  it('reconnaît le langage d’après le nom du fichier', () => {
    expect(languageOf('src/App.tsx')).toBe('tsx');
    expect(languageOf('Gitsune.Core/Program.cs')).toBe('csharp');
    expect(languageOf('crates/core/src/lib.rs')).toBe('rust');
    expect(languageOf('docker/Dockerfile')).toBe('docker');
    expect(languageOf('README')).toBeNull();
  });

  it('découpe les jetons par ligne sans perdre de texte', () => {
    const lines = ['const a = `x', 'y`; // fin', '/* bloc', ' suite */ let b = 2;'];
    const result = highlightLines(lines, 'typescript');
    expect(result.map(text)).toEqual(lines);
    // La chaîne sur deux lignes reste une chaîne sur la deuxième.
    expect(result[1].slice(0, 2)).toEqual([
      { text: 'y', cls: 'syn-string' },
      { text: '`', cls: 'syn-string' },
    ]);
    expect(result[2][0].cls).toBe('syn-comment');
    expect(result[0].find((t) => t.text === 'const')?.cls).toBe('syn-keyword');
  });

  it('colore un bloc côté ancien et côté nouveau', () => {
    const hunk: Hunk = {
      header: '@@ -1,2 +1,2 @@',
      oldStart: 1,
      oldLines: 2,
      newStart: 1,
      newLines: 2,
      lines: [
        { kind: 'context', oldNo: 1, newNo: 1, text: 'fn main() {' },
        { kind: 'del', oldNo: 2, newNo: null, text: '    let x = 1;' },
        { kind: 'add', oldNo: null, newNo: 2, text: '    let x = "1";' },
      ],
    };
    const result = highlightHunk(hunk, 'rust');
    expect(result.map(text)).toEqual(hunk.lines.map((l) => l.text));
    expect(result[2].some((t) => t.cls === 'syn-string')).toBe(true);
    expect(result[1].some((t) => t.cls === 'syn-number')).toBe(true);
  });

  it('laisse en texte brut un fichier trop long', () => {
    // Plus d'un million de caractères, ou plus de 20 000 lignes : pas de coloration.
    const wide = Array.from({ length: 2_000 }, () => `const a = "${'x'.repeat(600)}";`);
    const result = highlightLines(wide, 'typescript');
    expect(result).toHaveLength(wide.length);
    expect(result[0]).toEqual([{ text: wide[0], cls: '' }]);
    const long = Array.from({ length: 20_001 }, () => 'let a = 1;');
    expect(highlightLines(long, 'typescript')[0]).toEqual([{ text: 'let a = 1;', cls: '' }]);
    // Juste en dessous : coloré.
    expect(highlightLines(long.slice(0, 100), 'typescript')[0][0].cls).toBe('syn-keyword');
  });

  it('borne la coloration de tous les blocs d’une vue', () => {
    const hunk = (text: string): Hunk => ({
      header: '',
      oldStart: 1,
      oldLines: 1,
      newStart: 1,
      newLines: 1,
      lines: [{ kind: 'context', oldNo: 1, newNo: 1, text }],
    });
    const budget = highlightBudget(25);
    expect(budget.allows(hunk('0123456789'))).toBe(true);
    expect(budget.allows(hunk('0123456789'))).toBe(true);
    // Le bloc qui dépasse le budget, et tous les suivants, restent en texte brut.
    expect(budget.allows(hunk('0123456789'))).toBe(false);
    expect(budget.allows(hunk('a'))).toBe(false);
  });

  it('révèle les espaces et marque ceux de fin de ligne', () => {
    const out = revealWhitespace([{ text: '\ta b  ', cls: '' }]);
    expect(text(out)).toBe('→   a·b··');
    expect(out.filter((t) => t.cls.includes('ws-trailing'))).toHaveLength(2);
  });
});
