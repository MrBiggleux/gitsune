import { describe, expect, it } from 'vitest';
import { htmlToMarkdown, parseInline, parseMarkdown, plainText, slugify } from './markdown';

const doc = (text: string) => parseMarkdown(text, null, { document: true });

describe('Markdown d’un README (mode document)', () => {
  it('images, badges liés et liens relatifs ; rien de tel hors de ce mode', () => {
    const [p] = doc(
      '![Logo](docs/logo.png "titre") [![CI](https://img.shields.io/ci.svg)](https://ci.example.com) [guide](docs/guide.md) [haut](#installation)',
    );
    expect(p).toMatchObject({ kind: 'paragraph' });
    const content = (p as { content: unknown[] }).content;
    expect(content[0]).toEqual({ kind: 'image', src: 'docs/logo.png', alt: 'Logo' });
    expect(content[2]).toEqual({
      kind: 'link',
      href: 'https://ci.example.com',
      children: [{ kind: 'image', src: 'https://img.shields.io/ci.svg', alt: 'CI' }],
    });
    expect(content[4]).toMatchObject({ kind: 'link', href: 'docs/guide.md' });
    expect(content[6]).toMatchObject({ kind: 'link', href: '#installation' });
    // Jamais de schéma dangereux, même en mode document.
    expect(parseInline('[x](javascript:alert(1))', null, { document: true })[0]).toEqual({
      kind: 'text',
      text: 'x',
    });
    // Issues et commentaires : comme avant (pas d'image, lien relatif sans base inerte).
    expect(parseInline('![a](b.png)').some((n) => n.kind === 'image')).toBe(false);
    expect(parseInline('[guide](docs/guide.md)')).toEqual([{ kind: 'text', text: 'guide' }]);
  });

  it('tableaux GFM avec alignement', () => {
    const [table] = doc(
      '| Commande | Rôle |\n|:---|:---:|\n| `npm ci` | dépendances |\n| `npm test` | tests |',
    );
    expect(table).toMatchObject({ kind: 'table', align: ['left', 'center'] });
    const t = table as { head: unknown[][]; rows: unknown[][][] };
    expect(t.head.map(plainText as (c: unknown) => string)).toEqual(['Commande', 'Rôle']);
    expect(t.rows).toHaveLength(2);
    expect(t.rows[0][0]).toEqual([{ kind: 'code', text: 'npm ci' }]);
    // Sans mode document, une ligne à barres reste un paragraphe.
    expect(parseMarkdown('| a | b |\n|---|---|')[0].kind).toBe('paragraph');
  });

  it('HTML courant des README ramené au Markdown, hors code', () => {
    const html = [
      '<p align="center">',
      '  <img src="assets/logo.svg" alt="Logo" width="120">',
      '</p>',
      '<h1 align="center">Mon projet</h1>',
      '<!-- commentaire',
      'sur deux lignes -->',
      'Voir <a href="https://example.com">le site</a>.<br>',
      '```html',
      '<img src="garde.png">',
      '```',
      'Texte `<img src="x">` en code.',
    ].join('\n');
    const md = htmlToMarkdown(html);
    expect(md).toContain('![Logo](assets/logo.svg "width=120,height=")');
    expect(md).toContain('# Mon projet');
    expect(md).toContain('[le site](https://example.com)');
    expect(md).not.toContain('commentaire');
    expect(md).toContain('<img src="garde.png">');
    expect(md).toContain('`<img src="x">`');
    const blocks = doc(html);
    // La taille de `<img width>` suit l'image.
    expect(JSON.stringify(blocks)).toContain('"width":120');
    expect(blocks.find((b) => b.kind === 'heading')).toMatchObject({ level: 1 });
  });

  it('retours à la ligne : saut forcé seulement avec deux espaces ou <br>', () => {
    const [p] = doc('un\ndeux  \ntrois<br>\nquatre');
    const text = (p as { content: { text: string }[] }).content[0].text;
    expect(text).toBe('un\ndeux  \ntrois  \nquatre');
  });

  it('identifiant des titres comme GitHub', () => {
    expect(slugify('Démarrage rapide !')).toBe('démarrage-rapide-');
    expect(slugify('API & CLI')).toBe('api--cli');
  });
});
