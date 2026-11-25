/**
 * README de démo : logo du dépôt, badges, tableau, commandes (bash, PowerShell, session de
 * console avec sorties) et un guide cité, pour montrer le rendu et l'exécution des blocs.
 */
import type { ReadmeFile } from '../types';

const README = `<p align="center">
  <img src="public/gitsune.svg" alt="Gitsune" width="96">
</p>

<h1 align="center">Gitsune</h1>

<p align="center">
  <a href="https://github.com/MrBiggleux/gitsune/actions"><img src="https://img.shields.io/badge/build-passing-2ea44f" alt="Build"></a>
  <img src="https://img.shields.io/badge/licence-MIT-blue" alt="Licence MIT">
</p>

Client Git de bureau : graphe, comptes multiples, pull requests et résolution de conflits.
Voir aussi le [guide de contribution](docs/CONTRIBUTING.md) et la section [Démarrage](#démarrage).

## Démarrage

Installez les dépendances, puis lancez l’interface avec le moteur de démo :

\`\`\`bash
npm ci
npm run dev
\`\`\`

Sous Windows :

\`\`\`powershell
npm ci; npm run app
\`\`\`

## Vérifications

| Commande | Rôle |
|:---|:---|
| \`npm test\` | Tests de l’interface |
| \`cargo test --workspace\` | Tests du moteur |

\`\`\`console
$ npm run lint
> gitsune@0.5.0 lint
> eslint .
$ npm run typecheck
\`\`\`

## Publication

\`\`\`sh
export GITHUB_TOKEN=<votre-jeton>
npm run publication -- --release
\`\`\`

> Les installateurs sont produits pour Windows, Linux et macOS Apple Silicon.
`;

const GUIDE = `# Contribuer

1. Créez une branche depuis \`develop\`.
2. Vérifiez en local avant de pousser :

\`\`\`bash
npm run format:check && npm run lint && npm run typecheck && npm test
\`\`\`

[Retour au README](../README.md)
`;

export function demoReadme(file?: string | null): ReadmeFile | null {
  if (!file) return { path: 'README.md', content: README, truncated: false };
  if (file === 'docs/CONTRIBUTING.md') return { path: file, content: GUIDE, truncated: false };
  if (file === 'README.md') return { path: file, content: README, truncated: false };
  return null;
}

/** Logo de démo (SVG en adresse `data:`). */
export const DEMO_LOGO =
  'data:image/svg+xml;base64,' +
  btoa(
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#f97316"/><stop offset="1" stop-color="#e11d48"/></linearGradient></defs><rect width="64" height="64" rx="14" fill="url(#g)"/><path d="M18 44 32 16l14 28-14-8z" fill="#fff"/></svg>',
  );
