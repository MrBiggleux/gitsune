import { describe, expect, it } from 'vitest';
import { parseCloneLink } from './cloneLinks';
import {
  cleanMessage,
  isAbsoluteRepo,
  isBranchName,
  MAX_MESSAGE,
  parseGitsuneLink,
  repoRelativePath,
} from './gitsuneLinks';

const repo = encodeURIComponent('/home/moi/projets/baku');
const win = encodeURIComponent('C:\\Users\\moi\\src\\baku');

describe('liens profonds gitsune://', () => {
  it('reconnaît les six actions', () => {
    expect(parseGitsuneLink(`gitsune://open?repo=${repo}`)).toEqual({
      link: { action: 'open', repo: '/home/moi/projets/baku' },
    });
    expect(parseGitsuneLink(`gitsune://history?repo=${win}&path=src%2Fmain.ts`)).toEqual({
      link: { action: 'history', repo: 'C:\\Users\\moi\\src\\baku', path: 'src/main.ts' },
    });
    expect(parseGitsuneLink(`gitsune://commit?repo=${repo}&sha=ABCDEF1234567`)).toEqual({
      link: { action: 'commit', repo: '/home/moi/projets/baku', sha: 'abcdef1234567' },
    });
    expect(parseGitsuneLink(`gitsune://blame?repo=${repo}&path=a%5Cb.rs&line=42`)).toEqual({
      link: { action: 'blame', repo: '/home/moi/projets/baku', path: 'a/b.rs', line: 42 },
    });
    expect(parseGitsuneLink(`gitsune://blame?repo=${repo}&path=a.rs`)).toEqual({
      link: { action: 'blame', repo: '/home/moi/projets/baku', path: 'a.rs' },
    });
    expect(
      parseGitsuneLink(`gitsune://branch?repo=${repo}&name=feature%2FPROJ-12-x&create=1`),
    ).toEqual({
      link: {
        action: 'branch',
        repo: '/home/moi/projets/baku',
        name: 'feature/PROJ-12-x',
        create: true,
      },
    });
    expect(parseGitsuneLink(`gitsune://branch?repo=${repo}&name=main`)).toEqual({
      link: { action: 'branch', repo: '/home/moi/projets/baku', name: 'main', create: false },
    });
    const message = encodeURIComponent('feat: titre\r\n\r\nCorps du message\nPROJ-12');
    expect(parseGitsuneLink(`gitsune://commit-message?repo=${repo}&message=${message}`)).toEqual({
      link: {
        action: 'commit-message',
        repo: '/home/moi/projets/baku',
        message: 'feat: titre\n\nCorps du message\nPROJ-12',
      },
    });
  });

  it('accepte les variantes d’écriture du lien', () => {
    expect(parseGitsuneLink(`gitsune:open?repo=${repo}`)).toEqual({
      link: { action: 'open', repo: '/home/moi/projets/baku' },
    });
    expect(parseGitsuneLink(`  GITSUNE://Open/?repo=${repo}&inconnu=1 `)).toEqual({
      link: { action: 'open', repo: '/home/moi/projets/baku' },
    });
    expect(
      parseGitsuneLink(`gitsune://open?repo=${encodeURIComponent('\\\\nas\\git\\depot')}`),
    ).toEqual({ link: { action: 'open', repo: '\\\\nas\\git\\depot' } });
  });

  it('laisse les autres liens aux liens de clonage', () => {
    expect(parseGitsuneLink('gitsune://clone?url=https://github.com/a/b.git')).toBeNull();
    expect(parseGitsuneLink('x-github-client://openRepo/https://github.com/a/b')).toBeNull();
    expect(parseGitsuneLink('gitsune://supprimer?repo=/a')).toBeNull();
    const url = 'gitsune://open?repo=https%3A%2F%2Fgithub.com%2Fa%2Fb.git';
    expect(parseGitsuneLink(url)).toBeNull();
    expect(parseCloneLink(url)).toEqual({ url: 'https://github.com/a/b.git' });
  });

  it('refuse les paramètres invalides', () => {
    expect(parseGitsuneLink('gitsune://open')).toEqual({ error: 'repo' });
    expect(parseGitsuneLink('gitsune://open?repo=relatif%2Fdepot')).toEqual({ error: 'repo' });
    expect(parseGitsuneLink('gitsune://open?repo=%2Fa%2F..%2Fb')).toEqual({ error: 'repo' });
    expect(parseGitsuneLink('gitsune://open?repo=%2Fa%00b')).toEqual({ error: 'repo' });
    expect(parseGitsuneLink(`gitsune://history?repo=${repo}`)).toEqual({ error: 'path' });
    expect(parseGitsuneLink(`gitsune://history?repo=${repo}&path=..%2F..%2Fetc%2Fpasswd`)).toEqual({
      error: 'path',
    });
    expect(parseGitsuneLink(`gitsune://history?repo=${repo}&path=%2Fetc%2Fpasswd`)).toEqual({
      error: 'path',
    });
    expect(parseGitsuneLink(`gitsune://commit?repo=${repo}&sha=HEAD~1`)).toEqual({ error: 'sha' });
    expect(parseGitsuneLink(`gitsune://commit?repo=${repo}&sha=${'a'.repeat(65)}`)).toEqual({
      error: 'sha',
    });
    for (const line of ['0', '-3', '1.5', 'x', '123456789'])
      expect(parseGitsuneLink(`gitsune://blame?repo=${repo}&path=a&line=${line}`), line).toEqual({
        error: 'line',
      });
    for (const name of ['', 'a b', '-x', 'a..b', 'a.lock', 'a~1', '.cache/x', 'HEAD'])
      expect(
        parseGitsuneLink(`gitsune://branch?repo=${repo}&name=${encodeURIComponent(name)}`),
        name,
      ).toEqual({ error: 'name' });
    expect(parseGitsuneLink(`gitsune://commit-message?repo=${repo}&message=%20`)).toEqual({
      error: 'message',
    });
    const long = encodeURIComponent('x'.repeat(MAX_MESSAGE + 1));
    expect(parseGitsuneLink(`gitsune://commit-message?repo=${repo}&message=${long}`)).toEqual({
      error: 'message',
    });
    expect(parseGitsuneLink(`gitsune://open?repo=${repo}&x=${'a'.repeat(20_000)}`)).toBeNull();
  });

  it('valide chemins, noms et messages', () => {
    expect(isAbsoluteRepo('/srv/git')).toBe(true);
    expect(isAbsoluteRepo('D:/src')).toBe(true);
    expect(isAbsoluteRepo('src')).toBe(false);
    expect(isAbsoluteRepo('~/src')).toBe(false);
    expect(repoRelativePath('./src/./a.ts')).toBeNull();
    expect(repoRelativePath('./src/a.ts')).toBe('src/a.ts');
    expect(repoRelativePath('C:\\a.ts')).toBeNull();
    expect(isBranchName('feature/PROJ-12-titre')).toBe(true);
    expect(isBranchName('a@{1}')).toBe(false);
    expect(cleanMessage('a\u0007b\tc')).toBe('ab\tc');
  });
});
