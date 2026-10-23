/**
 * Moteur de démo : fichiers des assistants IA (instructions, skills, prompts) des dépôts
 * simulés, en mémoire. Le dépôt `gitsune` en a plusieurs ; les autres n'en ont aucun (état
 * vide de la page « Assistants IA »).
 */
import { matchCatalogue, parseFrontmatter, type Frontmatter } from '../aiAssistants';
import type { AiFile, AiFileState, AiFiles, AppError } from '../types';

interface DemoAiFile {
  content: string;
  state: AiFileState;
}

const stores = new Map<string, Map<string, DemoAiFile>>();

const tracked = (content: string): DemoAiFile => ({ content, state: 'tracked' });

const SEED: Record<string, DemoAiFile> = {
  'AGENTS.md': tracked(`# Gitsune — consignes pour les agents

Client Git de bureau : Tauri 2, React 19 / TypeScript et moteur Rust (libgit2).

## Conventions

- Textes de l’interface, commentaires et docs en français.
- Couleurs uniquement par variables CSS (\`src/styles/themes.css\`).
- Titres de commits en Conventional Commits.

## Vérifications

\`\`\`sh
npm run format:check && npm run lint && npm run typecheck && npm test
cargo clippy --workspace --all-targets -- -D warnings && cargo test --workspace
\`\`\`
`),
  'CLAUDE.md': tracked(`# Gitsune — notes pour Claude

Voir le README et docs/ARCHITECTURE.md.

- Opérations qui modifient un dépôt : passer par \`src/lib/actions.ts\`.
- Quelques « astuce React » en commentaire sont bienvenues.
`),
  '.github/copilot-instructions.md': tracked(`# Consignes pour GitHub Copilot

Réponds en français. Respecte les conventions d’AGENTS.md.
`),
  '.github/instructions/rust.instructions.md': tracked(`---
applyTo: "crates/**/*.rs,src-tauri/**/*.rs"
description: Moteur Rust
---
# Moteur Rust

- Erreurs par code (\`ErrorCode\`), jamais de message en dur.
- Travail lourd hors du fil de l’interface.
`),
  '.github/instructions/react.instructions.md': {
    content: `---
applyTo: "src/**/*.tsx"
---
# Composants React

- Sélecteurs zustand étroits ; lignes de liste en \`memo\`.
`,
    state: 'modified',
  },
  '.claude/skills/revue-de-code/SKILL.md': tracked(`---
name: revue-de-code
description: Relit un diff de Gitsune et liste les risques (performances, thèmes, i18n).
---
# Revue de code

## Quand l’utiliser

- Avant d’ouvrir une pull request.

## Étapes

1. Lire le diff complet.
2. Vérifier les textes (fr, en, sr) et les variables de thème.
3. Signaler tout parcours complet de l’historique.
`),
  '.claude/skills/revue-de-code/checklist.md': tracked('- [ ] i18n\n- [ ] thèmes\n'),
  '.claude/skills/release/SKILL.md': {
    content: `---
name: release
description: Prépare une version (journal des changements, étiquette).
---
# Release

1. Vérifier que la CI est verte.
2. Générer le journal depuis les Conventional Commits.
`,
    state: 'untracked',
  },
  '.github/prompts/tests.prompt.md': tracked(`---
description: Écrit les tests manquants pour le fichier ouvert
---
Écris des tests Vitest (ou Rust) pour le code sélectionné, en français.
`),
  '.claude/settings.json': tracked('{\n  "permissions": { "allow": ["Bash(npm test)"] }\n}\n'),
  'CLAUDE.local.md': { content: 'Mes préférences locales.\n', state: 'ignored' },
};

function storeOf(path: string): Map<string, DemoAiFile> {
  let store = stores.get(path);
  if (!store) {
    store = new Map(path.endsWith('/gitsune') ? Object.entries(structuredClone(SEED)) : []);
    stores.set(path, store);
  }
  return store;
}

const fail = (code: string, subject: string): never => {
  throw { code, subject } satisfies AppError;
};

/** Même règle que le moteur : relatif, sans `..`, hors de `.git`. */
function safeRel(rel: string): string {
  const parts = rel.trim().replace(/\\/g, '/').split('/');
  if (!rel.trim() || rel.trim().startsWith('/') || rel.includes(':')) fail('unsafePath', rel);
  const clean = parts.filter((p) => p && p !== '.');
  if (!clean.length || clean.some((p) => p === '..' || p.toLowerCase() === '.git'))
    fail('unsafePath', rel);
  return clean.join('/');
}

const bytes = (text: string) => new TextEncoder().encode(text).length;

export function demoAiFiles(path: string): AiFiles {
  const store = storeOf(path);
  const files: AiFile[] = [];
  for (const [rel, file] of store) {
    const match = matchCatalogue(rel);
    if (!match) continue;
    const fields: Frontmatter = /\.mdc?$/.test(rel) ? parseFrontmatter(file.content).fields : {};
    const folder = rel.slice(0, rel.lastIndexOf('/') + 1);
    const extraFiles =
      match.kind === 'skill'
        ? [...store.keys()].filter((k) => k !== rel && k.startsWith(folder)).length
        : 0;
    files.push({
      path: rel,
      kind: match.kind,
      tools: match.tools,
      name: fields.name ?? (match.kind === 'skill' ? folder.split('/').at(-2)! : null),
      description: fields.description ?? null,
      applyTo: fields.applyTo ?? null,
      scope: match.scope,
      size: bytes(file.content),
      state: file.state,
      local: match.local,
      extraFiles,
    });
  }
  const kinds = ['instructions', 'skill', 'prompt', 'agent', 'settings'];
  files.sort(
    (a, b) =>
      kinds.indexOf(a.kind) - kinds.indexOf(b.kind) ||
      a.path.split('/').length - b.path.split('/').length ||
      Number(a.local) - Number(b.local) ||
      a.path.localeCompare(b.path),
  );
  return { files, truncated: false, elapsedMs: 3 };
}

export function demoReadRepoFile(path: string, rel: string): string {
  return storeOf(path).get(safeRel(rel))?.content ?? '';
}

/** Écrit un fichier ; renvoie son nouvel état (pour les modifications du dépôt). */
export function demoWriteRepoFile(path: string, rel: string, content: string): AiFileState {
  const store = storeOf(path);
  const key = safeRel(rel);
  const current = store.get(key);
  const state: AiFileState = !current
    ? 'untracked'
    : current.state === 'tracked'
      ? 'modified'
      : current.state;
  store.set(key, { content, state });
  return state;
}

/** Supprime un fichier ; renvoie son état d'avant (`null` : il n'existait pas). */
export function demoDeleteRepoFile(path: string, rel: string): AiFileState | null {
  const store = storeOf(path);
  const key = safeRel(rel);
  const current = store.get(key);
  store.delete(key);
  return current?.state ?? null;
}

/** Pose un fichier avec son état Git, sans le compter comme modifié (données de départ). */
export function demoSeedRepoFile(path: string, rel: string, content: string, state: AiFileState) {
  storeOf(path).set(safeRel(rel), { content, state });
}

/** Le fichier existe-t-il (dans les fichiers simulés des assistants) ? */
export const demoRepoFileExists = (path: string, rel: string) => storeOf(path).has(safeRel(rel));
