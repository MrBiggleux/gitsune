import { describe, expect, it } from 'vitest';
import { readmeLink, repoPath } from './readmeLinks';

describe('liens d’un README', () => {
  it('chemins relatifs au fichier qui les cite, jamais hors du dépôt', () => {
    expect(repoPath('README.md', 'docs/guide.md')).toBe('docs/guide.md');
    expect(repoPath('docs/README.md', '../assets/logo.png')).toBe('assets/logo.png');
    expect(repoPath('docs/README.md', './img/a%20b.png')).toBe('docs/img/a b.png');
    expect(repoPath('docs/README.md', '/LICENSE')).toBe('LICENSE');
    expect(repoPath('README.md', '../secret')).toBeNull();
    expect(repoPath('README.md', '#titre')).toBeNull();
  });

  it('ancre, page web ou fichier (Markdown ou non)', () => {
    expect(readmeLink('README.md', '#Démarrage')).toEqual({ kind: 'anchor', id: 'démarrage' });
    expect(readmeLink('README.md', 'https://example.com')).toEqual({
      kind: 'web',
      url: 'https://example.com',
    });
    expect(readmeLink('README.md', 'docs/guide.md#install')).toEqual({
      kind: 'file',
      path: 'docs/guide.md',
      anchor: 'install',
      markdown: true,
    });
    expect(readmeLink('README.md', 'src/main.rs')).toMatchObject({ markdown: false });
    expect(readmeLink('README.md', '../hors.md')).toBeNull();
  });
});
