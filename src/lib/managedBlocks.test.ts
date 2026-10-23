import { describe, expect, it } from 'vitest';
import {
  blockContent,
  editedBlocks,
  findBlocks,
  hashText,
  removeBlock,
  upsertBlock,
} from './managedBlocks';
import { diffLines } from './textDiff';

describe('blocs gérés', () => {
  it('insère, met à jour et retire un bloc sans toucher au reste', () => {
    const base = '# Titre\n\nMes notes.';
    const t1 = upsertBlock(base, 'equipe/conv', 'v1', 'Règle A')!;
    expect(t1).toBe(
      '# Titre\n\nMes notes.\n\n<!-- gitsune:begin equipe/conv@v1 -->\nRègle A\n<!-- gitsune:end equipe/conv -->\n',
    );
    const t2 = upsertBlock(`${t1}Après.\n`, 'equipe/conv', 'v2', 'Règle B')!;
    expect(t2).toContain('@v2 -->\nRègle B\n<!-- gitsune:end');
    expect(t2.endsWith('Après.\n')).toBe(true);
    const blocks = findBlocks(t2)!;
    expect(blocks).toHaveLength(1);
    expect(blockContent(t2, blocks[0])).toBe('Règle B');
    expect(removeBlock(t2, 'equipe/conv')).toBe('# Titre\n\nMes notes.\nAprès.\n');
  });

  it('garde les fins de ligne CRLF et refuse les balises mal formées', () => {
    const t = upsertBlock('# T\r\n\r\nx\r\n', 's/a', 'v1', 'L1\nL2')!;
    expect(t).toContain('<!-- gitsune:begin s/a@v1 -->\r\nL1\r\nL2\r\n');
    expect(findBlocks('<!-- gitsune:begin s/a@v1 -->\nx\n')).toBeNull();
    expect(findBlocks('<!-- gitsune:end s/a -->\n')).toBeNull();
    expect(
      upsertBlock('<!-- gitsune:begin s/a@v1 -->\n<!-- gitsune:end s/b -->\n', 's/a', 'v2', 'y'),
    ).toBeNull();
  });

  it('détecte une modification à l’intérieur d’un bloc, pas autour', () => {
    const saved = upsertBlock('# T\n', 's/a', 'v1', 'Règle')!;
    expect(editedBlocks(saved, `${saved}Autre texte.\n`)).toEqual([]);
    expect(editedBlocks(saved, saved.replace('Règle', 'Règle à moi'))).toEqual(['s/a']);
  });

  it('calcule la même empreinte que le moteur (FNV-1a 64 bits)', () => {
    expect(hashText('')).toBe('cbf29ce484222325');
    expect(hashText('a')).toBe('af63dc4c8601ec8c');
  });
});

describe('diff de texte', () => {
  it('aligne les lignes communes', () => {
    const diff = diffLines('a\nb\nc\n', 'a\nB\nc\nd\n');
    expect(diff.map((l) => `${l.kind[0]}${l.text}`)).toEqual(['sa', 'rb', 'aB', 'sc', 'ad']);
    expect(diff[3]).toMatchObject({ oldNo: 3, newNo: 3 });
  });
});
