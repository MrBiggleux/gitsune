/**
 * Assistants IA : catalogue des fichiers que lisent Claude, Copilot, Codex, Cursor, Gemini et
 * Windsurf (miroir de crates/gitsune-core/src/ai.rs), en-tête YAML, modèles de fichiers et
 * « source unique » (AGENTS.md importé par CLAUDE.md).
 *
 * Ce module sert aussi au moteur de démo : il ne doit importer que des types (sinon le
 * moteur dépendrait du code commun qui l'attend ; voir scripts/check-bundle.mjs).
 */
import type { AiFileState, AiKind, AiTool } from './types';

export const AI_TOOLS: AiTool[] = ['claude', 'copilot', 'codex', 'cursor', 'gemini', 'windsurf'];
export const AI_KINDS: AiKind[] = ['instructions', 'skill', 'prompt', 'agent', 'settings'];

type Pattern =
  | { file: string }
  | { dir: string; suffix: string; recursive?: boolean }
  | { skills: string }
  | { nested: string };

interface CatalogueEntry {
  pattern: Pattern;
  kind: AiKind;
  tools: AiTool[];
  local?: boolean;
}

/** AGENTS.md : format commun lu par Codex, Copilot (agent et VS Code) et Cursor. */
const AGENTS_READERS: AiTool[] = ['codex', 'copilot', 'cursor'];

/** Où chaque assistant cherche ses fichiers (même ordre que le moteur Rust). */
export const AI_CATALOGUE: CatalogueEntry[] = [
  { pattern: { file: 'AGENTS.md' }, kind: 'instructions', tools: AGENTS_READERS },
  { pattern: { nested: 'AGENTS.md' }, kind: 'instructions', tools: AGENTS_READERS },
  { pattern: { file: 'CLAUDE.md' }, kind: 'instructions', tools: ['claude'] },
  { pattern: { file: '.claude/CLAUDE.md' }, kind: 'instructions', tools: ['claude'] },
  { pattern: { file: 'CLAUDE.local.md' }, kind: 'instructions', tools: ['claude'], local: true },
  { pattern: { nested: 'CLAUDE.md' }, kind: 'instructions', tools: ['claude'] },
  {
    pattern: { file: '.github/copilot-instructions.md' },
    kind: 'instructions',
    tools: ['copilot'],
  },
  {
    pattern: { dir: '.github/instructions', suffix: '.instructions.md' },
    kind: 'instructions',
    tools: ['copilot'],
  },
  { pattern: { file: 'GEMINI.md' }, kind: 'instructions', tools: ['gemini'] },
  { pattern: { nested: 'GEMINI.md' }, kind: 'instructions', tools: ['gemini'] },
  { pattern: { dir: '.cursor/rules', suffix: '.mdc' }, kind: 'instructions', tools: ['cursor'] },
  { pattern: { file: '.cursorrules' }, kind: 'instructions', tools: ['cursor'] },
  {
    pattern: { dir: '.windsurf/rules', suffix: '.md' },
    kind: 'instructions',
    tools: ['windsurf'],
  },
  { pattern: { file: '.windsurfrules' }, kind: 'instructions', tools: ['windsurf'] },
  { pattern: { skills: '.claude/skills' }, kind: 'skill', tools: ['claude'] },
  { pattern: { skills: '.github/skills' }, kind: 'skill', tools: ['copilot'] },
  { pattern: { dir: '.github/prompts', suffix: '.prompt.md' }, kind: 'prompt', tools: ['copilot'] },
  {
    pattern: { dir: '.claude/commands', suffix: '.md', recursive: true },
    kind: 'prompt',
    tools: ['claude'],
  },
  { pattern: { dir: '.github/agents', suffix: '.agent.md' }, kind: 'agent', tools: ['copilot'] },
  {
    pattern: { dir: '.github/chatmodes', suffix: '.chatmode.md' },
    kind: 'agent',
    tools: ['copilot'],
  },
  { pattern: { dir: '.claude/agents', suffix: '.md' }, kind: 'agent', tools: ['claude'] },
  { pattern: { file: '.claude/settings.json' }, kind: 'settings', tools: ['claude'] },
  {
    pattern: { file: '.claude/settings.local.json' },
    kind: 'settings',
    tools: ['claude'],
    local: true,
  },
  { pattern: { file: '.mcp.json' }, kind: 'settings', tools: ['claude'] },
];

export interface CatalogueMatch {
  kind: AiKind;
  tools: AiTool[];
  local: boolean;
  /** Dossier couvert par des instructions imbriquées. */
  scope: string | null;
}

function matches(pattern: Pattern, rel: string): boolean {
  if ('file' in pattern) return rel === pattern.file;
  if ('nested' in pattern) {
    const slash = rel.lastIndexOf('/');
    // `.claude/CLAUDE.md` est une instruction racine (déjà au catalogue).
    const parent = rel.slice(0, slash);
    return (
      slash > 0 &&
      rel.slice(slash + 1) === pattern.nested &&
      !(parent.startsWith('.') && !parent.includes('/'))
    );
  }
  if ('skills' in pattern) {
    const rest = rel.startsWith(`${pattern.skills}/`) ? rel.slice(pattern.skills.length + 1) : '';
    const name = rest.endsWith('/SKILL.md') ? rest.slice(0, -'/SKILL.md'.length) : '';
    return !!name && !name.includes('/');
  }
  if (!rel.startsWith(`${pattern.dir}/`)) return false;
  const rest = rel.slice(pattern.dir.length + 1);
  return (
    rest.toLowerCase().endsWith(pattern.suffix) && (!!pattern.recursive || !rest.includes('/'))
  );
}

/** Rôle d'un fichier pour les assistants (`null` : aucun ne le lit). */
export function matchCatalogue(rel: string): CatalogueMatch | null {
  const hits = AI_CATALOGUE.filter((e) => matches(e.pattern, rel));
  if (!hits.length) return null;
  const nested = hits.some((h) => 'nested' in h.pattern);
  return {
    kind: hits[0].kind,
    tools: [...new Set(hits.flatMap((h) => h.tools))],
    local: hits.some((h) => h.local),
    scope: nested ? rel.slice(0, rel.lastIndexOf('/')) : null,
  };
}

/* ── En-tête YAML ─────────────────────────────────────────────────────────── */

export interface Frontmatter {
  name?: string;
  description?: string;
  /** `applyTo` (Copilot) ou `globs` (Cursor). */
  applyTo?: string;
}

export type FrontmatterField = keyof Frontmatter;

const HEADER = /^\uFEFF?---\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)/;

const unquote = (value: string) => {
  let v = value.trim();
  if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'")))
    v = v.slice(1, -1);
  if (v.startsWith('[') && v.endsWith(']'))
    v = v
      .slice(1, -1)
      .split(',')
      .map((p) => p.trim().replace(/^["']|["']$/g, ''))
      .join(', ');
  return v.trim();
};

/**
 * En-tête YAML (`---` … `---`) : `name`, `description`, `applyTo` / `globs`, et le corps qui
 * suit. Lecture simple, comme le moteur : valeurs sur une ligne ou repliées (`>`, `|`,
 * lignes indentées).
 */
export function parseFrontmatter(text: string): {
  fields: Frontmatter;
  body: string;
  hasHeader: boolean;
} {
  const header = HEADER.exec(text);
  if (!header) return { fields: {}, body: text, hasHeader: false };
  const pairs: [string, string][] = [];
  for (const line of header[1].split(/\r?\n/)) {
    if (/^[ \t]/.test(line) || !line.trim()) {
      const last = pairs.at(-1);
      const part = line.trim().replace(/^- /, '');
      if (last && part) last[1] = last[1] ? `${last[1]} ${part}` : part;
      continue;
    }
    const colon = line.indexOf(':');
    if (colon < 0) continue;
    const value = line.slice(colon + 1).trim();
    pairs.push([line.slice(0, colon).trim(), ['>', '|', '>-', '|-'].includes(value) ? '' : value]);
  }
  const fields: Frontmatter = {};
  for (const [key, raw] of pairs) {
    const value = unquote(raw);
    if (!value) continue;
    if (key === 'name') fields.name = value;
    else if (key === 'description') fields.description = value;
    else if (key === 'applyTo' || key === 'globs' || key === 'paths') fields.applyTo = value;
  }
  return { fields, body: text.slice(header[0].length), hasHeader: true };
}

/** Remplace le corps (ce qui suit l'en-tête YAML) en gardant l'en-tête tel quel. */
export function withBody(text: string, body: string): string {
  const current = parseFrontmatter(text).body;
  return text.slice(0, text.length - current.length) + body;
}

/** Champs d'en-tête utiles pour un fichier, avec la clé YAML de chacun. */
export function frontmatterFields(rel: string): { field: FrontmatterField; key: string }[] {
  const lower = rel.toLowerCase();
  const match = matchCatalogue(rel);
  if (!match) return [];
  if (match.kind === 'skill')
    return [
      { field: 'name', key: 'name' },
      { field: 'description', key: 'description' },
    ];
  if (lower.endsWith('.instructions.md'))
    return [
      { field: 'applyTo', key: 'applyTo' },
      { field: 'description', key: 'description' },
    ];
  if (lower.endsWith('.mdc'))
    return [
      { field: 'description', key: 'description' },
      { field: 'applyTo', key: 'globs' },
    ];
  if (lower.startsWith('.claude/agents/'))
    return [
      { field: 'name', key: 'name' },
      { field: 'description', key: 'description' },
    ];
  if (match.kind === 'prompt' || match.kind === 'agent')
    return [{ field: 'description', key: 'description' }];
  return [];
}

/** YAML d'une valeur sur une ligne (entre guillemets si elle contient des caractères spéciaux). */
const yamlValue = (value: string) =>
  /^[\w./*\-, ]*$/.test(value) && !/^[-\s]/.test(value) && !value.includes(': ')
    ? value
    : JSON.stringify(value);

/**
 * Remplace (ou ajoute) un champ de l'en-tête YAML ; une valeur vide le retire. Les autres
 * lignes de l'en-tête et le corps restent intacts. Ajoute l'en-tête s'il manque.
 */
export function setFrontmatterField(text: string, key: string, value: string): string {
  const clean = value.replace(/\r?\n/g, ' ').trim();
  const header = HEADER.exec(text);
  if (!header) {
    if (!clean) return text;
    return `---\n${key}: ${yamlValue(clean)}\n---\n${text}`;
  }
  const lines = header[1].split(/\r?\n/);
  const out: string[] = [];
  let replaced = false;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const own = !/^[ \t]/.test(line) && line.slice(0, line.indexOf(':')).trim() === key;
    if (!own) {
      out.push(line);
      continue;
    }
    // Saute la valeur repliée (lignes indentées qui suivent).
    while (i + 1 < lines.length && /^[ \t]/.test(lines[i + 1])) i++;
    if (clean && !replaced) out.push(`${key}: ${yamlValue(clean)}`);
    replaced = true;
  }
  if (!replaced && clean) out.push(`${key}: ${yamlValue(clean)}`);
  const kept = out.filter((l, i) => l.trim() || i < out.length - 1);
  if (!kept.some((l) => l.trim())) return text.slice(header[0].length);
  return `---\n${kept.join('\n')}\n---\n${text.slice(header[0].length)}`;
}

/* ── Modèles ──────────────────────────────────────────────────────────────── */

/** Nom de fichier ou de dossier tiré d'un libellé (« Revue de code » → `revue-de-code`). */
export function slugify(name: string): string {
  return name
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

export type AiTemplateId =
  | 'agents'
  | 'claude'
  | 'copilot'
  | 'copilotPath'
  | 'claudeSkill'
  | 'copilotSkill'
  | 'prompt'
  | 'claudeCommand';

export interface AiTemplate {
  id: AiTemplateId;
  kind: AiKind;
  tools: AiTool[];
  /** Le modèle demande un nom (skill, prompt…) ; `glob` : aussi des fichiers visés. */
  needs: 'none' | 'name' | 'nameAndGlob';
  path: (slug: string) => string;
  content: (name: string, glob: string) => string;
}

const INSTRUCTIONS = `## Projet

<!-- En deux ou trois phrases : ce que fait le dépôt, ses technologies. -->

## Conventions

- <!-- Style de code, nommage, langue des commentaires… -->

## Vérifications

- <!-- Commandes à lancer avant de proposer une modification (tests, lint…). -->
`;

export const AI_TEMPLATES: AiTemplate[] = [
  {
    id: 'agents',
    kind: 'instructions',
    tools: AGENTS_READERS,
    needs: 'none',
    path: () => 'AGENTS.md',
    content: () => `# Consignes pour les agents\n\n${INSTRUCTIONS}`,
  },
  {
    id: 'claude',
    kind: 'instructions',
    tools: ['claude'],
    needs: 'none',
    path: () => 'CLAUDE.md',
    content: () => `# Consignes pour Claude\n\n${INSTRUCTIONS}`,
  },
  {
    id: 'copilot',
    kind: 'instructions',
    tools: ['copilot'],
    needs: 'none',
    path: () => '.github/copilot-instructions.md',
    content: () => `# Consignes pour GitHub Copilot\n\n${INSTRUCTIONS}`,
  },
  {
    id: 'copilotPath',
    kind: 'instructions',
    tools: ['copilot'],
    needs: 'nameAndGlob',
    path: (slug) => `.github/instructions/${slug}.instructions.md`,
    content: (name, glob) =>
      `---\napplyTo: ${yamlValue(glob || '**')}\n---\n# ${name}\n\n- <!-- Consignes propres à ces fichiers. -->\n`,
  },
  {
    id: 'claudeSkill',
    kind: 'skill',
    tools: ['claude'],
    needs: 'name',
    path: (slug) => `.claude/skills/${slug}/SKILL.md`,
    content: (name) => skillTemplate(name),
  },
  {
    id: 'copilotSkill',
    kind: 'skill',
    tools: ['copilot'],
    needs: 'name',
    path: (slug) => `.github/skills/${slug}/SKILL.md`,
    content: (name) => skillTemplate(name),
  },
  {
    id: 'prompt',
    kind: 'prompt',
    tools: ['copilot'],
    needs: 'name',
    path: (slug) => `.github/prompts/${slug}.prompt.md`,
    content: (name) =>
      `---\ndescription: ${yamlValue(name)}\n---\n<!-- Demande réutilisable, à lancer avec /${slugify(name)} dans Copilot Chat. -->\n`,
  },
  {
    id: 'claudeCommand',
    kind: 'prompt',
    tools: ['claude'],
    needs: 'name',
    path: (slug) => `.claude/commands/${slug}.md`,
    content: (name) =>
      `---\ndescription: ${yamlValue(name)}\n---\n<!-- Commande /${slugify(name)} de Claude Code ; $ARGUMENTS reprend ce qui suit la commande. -->\n`,
  },
];

/** Modèle d'une nouvelle skill (`SKILL.md`). */
export function skillTemplate(name: string): string {
  return `---\nname: ${slugify(name) || 'ma-skill'}\ndescription: ${yamlValue(
    `${name} : quand l’utiliser et ce qu’elle fait.`,
  )}\n---\n# ${name}\n\n## Quand l’utiliser\n\n- <!-- Situations où l’assistant doit s’en servir. -->\n\n## Étapes\n\n1. <!-- … -->\n`;
}

/* ── Source unique ────────────────────────────────────────────────────────── */

/** Ligne d'import de Claude Code : CLAUDE.md reprend le contenu d'AGENTS.md. */
export const AGENTS_IMPORT = '@AGENTS.md';

/** CLAUDE.md importe déjà AGENTS.md. */
export const importsAgents = (claude: string) => /^@(\.\/)?AGENTS\.md\s*$/m.test(claude);

/** CLAUDE.md réduit à l'import d'AGENTS.md (les consignes propres à Claude peuvent suivre). */
export const claudeImporting = () =>
  `${AGENTS_IMPORT}\n\n<!-- Consignes propres à Claude ci-dessous (AGENTS.md est lu aussi par Copilot et Codex). -->\n`;

/** Pastilles d'état Git, de la plus neutre à la plus visible. */
export const STATE_ORDER: AiFileState[] = ['tracked', 'modified', 'added', 'untracked', 'ignored'];
