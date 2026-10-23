/**
 * Règles .gitignore : construction des règles proposées par les menus, et un évaluateur
 * de motifs (glob à la façon de Git) pour le moteur de démo. Le vrai moteur évalue les
 * règles en Rust (crate `ignore`).
 */
import type { IgnoreEntry, IgnorePreview } from './types';

/** Tous les fichiers d'un dossier (ancré à la racine du dépôt). */
export const ruleForFolder = (dir: string) => `/${dir.replace(/^\/+|\/+$/g, '')}/`;

/** Extension d'un nom de fichier (`archive.tar.gz` → `gz`), `null` sans extension. */
export function extensionOf(name: string): string | null {
  const base = name.split('/').pop() ?? name;
  const dot = base.lastIndexOf('.');
  return dot > 0 && dot < base.length - 1 ? base.slice(dot + 1) : null;
}

/** Tous les fichiers d'une extension, où qu'ils soient. */
export const ruleForExtension = (ext: string) => `*.${ext}`;

/** Un fichier précis (ancré : un homonyme dans un autre dossier n'est pas concerné). */
export const ruleForFile = (path: string) => `/${path.replace(/^\/+/, '')}`;

interface Rule {
  regex: RegExp;
  negate: boolean;
  dirOnly: boolean;
}

/** Glob Git → expression régulière sur un chemin relatif (`a/b/c`). */
function compile(line: string): Rule | null {
  let pattern = line.replace(/(?<!\\)\s+$/, '');
  if (!pattern || pattern.startsWith('#')) return null;
  const negate = pattern.startsWith('!');
  if (negate) pattern = pattern.slice(1);
  if (pattern.startsWith('\\')) pattern = pattern.slice(1);
  const dirOnly = pattern.endsWith('/');
  pattern = pattern.replace(/\/+$/, '');
  if (!pattern) return null;
  // Un « / » au début ou au milieu ancre le motif à la racine ; sinon il vaut à tout niveau.
  const anchored = pattern.includes('/');
  pattern = pattern.replace(/^\//, '');
  let re = '';
  for (let i = 0; i < pattern.length; i++) {
    const c = pattern[i];
    if (c === '*') {
      if (pattern[i + 1] === '*') {
        const slash = pattern[i + 2] === '/';
        re += slash ? '(?:.*/)?' : '.*';
        i += slash ? 2 : 1;
      } else re += '[^/]*';
    } else if (c === '?') re += '[^/]';
    else if (c === '[') {
      const end = pattern.indexOf(']', i + 1);
      if (end < 0) re += '\\[';
      else {
        re += `[${pattern.slice(i + 1, end).replace(/^!/, '^')}]`;
        i = end;
      }
    } else if (c === '\\' && i + 1 < pattern.length) re += `\\${pattern[++i]}`;
    else re += c.replace(/[.+^${}()|\\]/g, '\\$&');
  }
  return {
    regex: new RegExp(`^${anchored ? '' : '(?:.*/)?'}${re}$`),
    negate,
    dirOnly,
  };
}

/** Motif simple (sans `!` ni `/` final) → expression régulière sur un chemin relatif. */
export const globRegex = (pattern: string): RegExp | null => compile(pattern)?.regex ?? null;

/** Évaluateur : `true` ignoré, `false` réinclus (`!`), `null` sans règle concernée. */
export function ignoreMatcher(rules: string) {
  const compiled = rules
    .split(/\r?\n/)
    .map(compile)
    .filter((r): r is Rule => r !== null);
  return (path: string, isDir: boolean): boolean | null => {
    let result: boolean | null = null;
    for (const rule of compiled) {
      if (rule.dirOnly && !isDir) continue;
      if (rule.regex.test(path)) result = !rule.negate;
    }
    return result;
  };
}

/**
 * Éléments que `rules` ignorerait parmi des chemins (dossiers en `/`) : dossier ignoré le
 * plus haut placé, sinon le fichier lui-même (même logique que le moteur).
 */
export function previewIgnore(
  candidates: { path: string; tracked: boolean }[],
  rules: string,
  max = 2000,
): IgnorePreview {
  const matches = ignoreMatcher(rules);
  const dirs = new Map<string, IgnoreEntry>();
  const files = new Map<string, IgnoreEntry>();
  for (const { path, tracked } of candidates) {
    const isDir = path.endsWith('/');
    const parts = path.replace(/\/+$/, '').split('/');
    for (let depth = 1; depth <= parts.length; depth++) {
      const prefix = parts.slice(0, depth).join('/');
      const asDir = depth < parts.length || isDir;
      if (matches(prefix, asDir) !== true) continue;
      const key = asDir ? `${prefix}/` : prefix;
      const map = asDir ? dirs : files;
      const entry = map.get(key) ?? { path: key, isDir: asDir, tracked: false, files: 0 };
      entry.files = asDir ? entry.files + 1 : 1;
      entry.tracked ||= tracked;
      map.set(key, entry);
      break;
    }
  }
  const sort = (m: Map<string, IgnoreEntry>) =>
    [...m.values()].sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
  const all = [...sort(dirs), ...sort(files)];
  return {
    entries: all.slice(0, max),
    total: all.length,
    tracked: all.filter((e) => e.tracked).length,
    truncated: all.length > max,
  };
}

/** Modèles courants proposés dans l'éditeur des paramètres du dépôt. */
export const IGNORE_TEMPLATES: { id: string; label: string; rules: string }[] = [
  {
    id: 'node',
    label: 'Node.js',
    rules: 'node_modules/\ndist/\n.npm/\n*.log\nnpm-debug.log*\n.env\n.env.*\n!.env.example\n',
  },
  {
    id: 'dotnet',
    label: '.NET / C#',
    rules: '[Bb]in/\n[Oo]bj/\n*.user\n*.suo\n.vs/\n*.rsuser\nTestResults/\n*.nupkg\npackages/\n',
  },
  { id: 'rust', label: 'Rust', rules: '/target/\n**/*.rs.bk\n' },
  {
    id: 'python',
    label: 'Python',
    rules: '__pycache__/\n*.py[cod]\n.venv/\nvenv/\n.pytest_cache/\n',
  },
  { id: 'jetbrains', label: 'JetBrains', rules: '.idea/\n*.iml\nout/\n' },
  {
    id: 'vscode',
    label: 'VS Code',
    rules: '.vscode/*\n!.vscode/settings.json\n!.vscode/extensions.json\n',
  },
  { id: 'macos', label: 'macOS', rules: '.DS_Store\n.AppleDouble\n._*\n' },
  {
    id: 'windows',
    label: 'Windows',
    rules: 'Thumbs.db\nehthumbs.db\nDesktop.ini\n$RECYCLE.BIN/\n',
  },
];
