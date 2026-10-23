/**
 * Démo : sous-modules simulés des dépôts de démonstration (gitsune : un à jour, un extrait
 * à un autre commit ; dotfiles : un non initialisé).
 */
import type { SubmoduleInfo } from '../types';

const id = (seed: string) => {
  let h = 0x811c9dc5;
  let out = '';
  for (let i = 0; out.length < 40; i++) {
    h = Math.imul(h ^ seed.charCodeAt(i % seed.length) ^ i, 0x01000193) >>> 0;
    out += h.toString(16).padStart(8, '0');
  }
  return out.slice(0, 40);
};

export function initialSubmodules(path: string): SubmoduleInfo[] {
  if (path.endsWith('/gitsune')) {
    return [
      {
        name: 'docs/site',
        path: 'docs/site',
        url: 'https://github.com/MrBiggleux/gitsune-site.git',
        branch: null,
        headId: id('site-head'),
        indexId: id('site-head'),
        workdirId: id('site-local'),
        status: 'modified',
      },
      {
        name: 'vendor/theme-kit',
        path: 'vendor/theme-kit',
        url: 'https://github.com/MrBiggleux/theme-kit.git',
        branch: 'main',
        headId: id('theme'),
        indexId: id('theme'),
        workdirId: id('theme'),
        status: 'up-to-date',
      },
    ];
  }
  if (path.endsWith('/dotfiles')) {
    return [
      {
        name: 'vim/pack/plugins/start/sensible',
        path: 'vim/pack/plugins/start/sensible',
        url: 'https://github.com/tpope/vim-sensible.git',
        branch: null,
        headId: id('sensible'),
        indexId: id('sensible'),
        workdirId: null,
        status: 'uninitialized',
      },
    ];
  }
  return [];
}

/** Identifiant de commit factice pour un sous-module ajouté. */
export const fakeCommitId = id;
