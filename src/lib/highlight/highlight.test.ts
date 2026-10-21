import { describe, expect, it } from 'vitest';
import type { Hunk } from '../types';
import { highlightHunk, highlightLines, languageOf, revealWhitespace } from './index';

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

  it('révèle les espaces et marque ceux de fin de ligne', () => {
    const out = revealWhitespace([{ text: '\ta b  ', cls: '' }]);
    expect(text(out)).toBe('→   a·b··');
    expect(out.filter((t) => t.cls.includes('ws-trailing'))).toHaveLength(2);
  });
});
