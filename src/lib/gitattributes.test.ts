import { describe, expect, it } from 'vitest';
import {
  attrKind,
  normalizingRules,
  parseAttr,
  parseAttributes,
  previewAttributes,
  resolveAttributes,
} from './gitattributes';

const DRAFT = `# fins de ligne
* text=auto
*.png binary
[attr]genere -diff linguist-generated
package-lock.json genere
build/ -text
!*.rs eol=lf
*.psd filter=lfs diff=lfs merge=lfs -text
README.md
*.sh !text eol=lf
`;

describe('.gitattributes', () => {
  it('lit règles, macros et problèmes', () => {
    const parsed = parseAttributes(DRAFT);
    expect(parsed.rules.map((r) => r.line)).toEqual([2, 3, 5, 6, 7, 8, 9, 10]);
    expect(parsed.rules[0].attrs).toEqual([{ name: 'text', state: 'value', value: 'auto' }]);
    expect(parsed.macros.get('genere')?.map((a) => a.name)).toEqual(['diff', 'linguist-generated']);
    expect(parsed.problems).toEqual([
      { line: 6, kind: 'directory', fix: 'build/**' },
      { line: 7, kind: 'negative' },
      { line: 9, kind: 'noAttributes' },
    ]);
  });

  it('classe les attributs par famille', () => {
    expect(attrKind(parseAttr('eol=crlf'))).toBe('eol');
    expect(attrKind(parseAttr('-text'))).toBe('binary');
    expect(attrKind(parseAttr('binary'))).toBe('binary');
    expect(attrKind(parseAttr('filter=lfs'))).toBe('lfs');
    expect(attrKind(parseAttr('diff=csharp'))).toBe('diff');
    expect(attrKind(parseAttr('linguist-generated'))).toBe('other');
  });

  it('résout les attributs d’un chemin : la dernière règle gagne, macros dépliées', () => {
    const parsed = parseAttributes(DRAFT);
    const text = (lines: number[]) =>
      resolveAttributes(parsed, lines).map(
        ({ attr, line }) => `${attr.state === 'unset' ? '-' : ''}${attr.name}@${line}`,
      );
    expect(text([2, 3])).toEqual(['binary@3', '-diff@3', '-merge@3', '-text@3']);
    expect(text([2, 5])).toEqual(['-diff@5', 'genere@5', 'linguist-generated@5', 'text@2']);
    // `!text` : redevient non spécifié.
    expect(text([2, 10])).toEqual(['eol@10']);
  });

  it('aperçu de démo : fichiers par règle et règles d’un chemin', () => {
    const files = ['src/app.rs', 'logo.png', 'docs/img/a.png', 'build/out.js', 'package-lock.json'];
    const preview = previewAttributes(files, DRAFT, '/docs/img/b.png');
    expect(preview.files).toBe(5);
    expect(preview.rules.map((r) => [r.line, r.files])).toEqual([
      [2, 5],
      [3, 2],
      [5, 1],
      [6, 0],
      [7, 0],
      [8, 0],
      [9, 0],
      [10, 0],
    ]);
    expect(preview.rules[1].samples).toEqual(['docs/img/a.png', 'logo.png']);
    expect(preview.probe).toEqual([2, 3]);
  });

  it('repère un changement des règles de normalisation', () => {
    const base = normalizingRules('* text=auto\n*.md diff=markdown\n');
    expect(normalizingRules('* text=auto\n*.md diff=markdown\n# commentaire\n')).toBe(base);
    expect(normalizingRules('* text=auto\n*.md diff=markdown linguist-documentation\n')).toBe(base);
    expect(normalizingRules('* text=auto eol=lf\n*.md diff=markdown\n')).not.toBe(base);
    expect(normalizingRules('[attr]bin -text\n*.dat bin\n')).not.toBe('');
  });
});
