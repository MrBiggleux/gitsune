/**
 * Règles .gitattributes : lecture d'un brouillon (motifs, attributs, macros), problèmes
 * signalés dans l'éditeur, attributs qui s'appliquent à un chemin, et modèles. Le vrai
 * moteur trouve les fichiers concernés en Rust (attributes.rs) ; `previewAttributes` sert
 * au moteur de démo.
 */
import { globRegex } from './gitignore';
import type { AttributesPreview } from './types';

/** `text` (posé), `-text` (retiré), `!text` (non spécifié), `eol=lf` (valeur). */
export type AttrState = 'set' | 'unset' | 'unspecified' | 'value';

export interface Attr {
  name: string;
  state: AttrState;
  value?: string;
}

/** Famille d'un attribut, pour sa couleur : fins de ligne, binaire, LFS, diff / fusion. */
export type AttrKind = 'eol' | 'binary' | 'lfs' | 'diff' | 'other';

export interface AttrRule {
  /** Ligne dans le fichier (à partir de 1). */
  line: number;
  pattern: string;
  attrs: Attr[];
}

export type AttrProblemKind = 'negative' | 'directory' | 'noAttributes' | 'quoted';

export interface AttrProblem {
  line: number;
  kind: AttrProblemKind;
  /** Motif corrigé proposé (`dossier/` → `dossier/**`). */
  fix?: string;
}

export interface ParsedAttributes {
  rules: AttrRule[];
  /** Macros définies par `[attr]nom …` (en plus de `binary`, prédéfinie). */
  macros: Map<string, Attr[]>;
  problems: AttrProblem[];
}

/** Macro prédéfinie par Git. */
const BINARY: Attr[] = [
  { name: 'diff', state: 'unset' },
  { name: 'merge', state: 'unset' },
  { name: 'text', state: 'unset' },
];

export function parseAttr(token: string): Attr {
  if (token.startsWith('-')) return { name: token.slice(1), state: 'unset' };
  if (token.startsWith('!')) return { name: token.slice(1), state: 'unspecified' };
  const eq = token.indexOf('=');
  if (eq > 0) return { name: token.slice(0, eq), state: 'value', value: token.slice(eq + 1) };
  return { name: token, state: 'set' };
}

/** Texte d'un attribut tel qu'on l'écrit dans le fichier. */
export function attrText(attr: Attr): string {
  if (attr.state === 'unset') return `-${attr.name}`;
  if (attr.state === 'unspecified') return `!${attr.name}`;
  if (attr.state === 'value') return `${attr.name}=${attr.value}`;
  return attr.name;
}

export function parseAttributes(text: string): ParsedAttributes {
  const rules: AttrRule[] = [];
  const macros = new Map<string, Attr[]>();
  const problems: AttrProblem[] = [];
  text.split(/\r?\n/).forEach((raw, i) => {
    const line = i + 1;
    const trimmed = raw.trim();
    if (!trimmed || trimmed.startsWith('#')) return;
    const tokens = trimmed.split(/\s+/);
    if (tokens[0].startsWith('[attr]')) {
      macros.set(tokens[0].slice(6), tokens.slice(1).map(parseAttr));
      return;
    }
    const [pattern, ...attrs] = tokens;
    rules.push({ line, pattern, attrs: attrs.map(parseAttr) });
    if (pattern.startsWith('"')) problems.push({ line, kind: 'quoted' });
    else if (pattern.startsWith('!')) problems.push({ line, kind: 'negative' });
    else if (pattern.endsWith('/')) problems.push({ line, kind: 'directory', fix: `${pattern}**` });
    else if (!attrs.length) problems.push({ line, kind: 'noAttributes' });
  });
  return { rules, macros, problems };
}

export function attrKind(attr: Attr): AttrKind {
  const { name, state, value } = attr;
  if (value === 'lfs' && (name === 'filter' || name === 'diff' || name === 'merge')) return 'lfs';
  if (
    name === 'binary' ||
    (state === 'unset' && (name === 'text' || name === 'diff' || name === 'merge'))
  )
    return 'binary';
  if (['text', 'eol', 'crlf', 'working-tree-encoding'].includes(name)) return 'eol';
  if (name === 'diff' || name === 'merge') return 'diff';
  return 'other';
}

/** Attribut qui s'applique à un chemin, avec la ligne de la règle qui le fixe. */
export interface ResolvedAttr {
  attr: Attr;
  line: number;
  /** Venu d'une macro (`binary` → `-diff`…). */
  macro?: string;
}

/**
 * Attributs d'un chemin d'après les règles qui le concernent (`lines`, dans l'ordre du
 * fichier) : une règle plus bas l'emporte, et une macro pose aussi ses attributs.
 */
export function resolveAttributes(parsed: ParsedAttributes, lines: number[]): ResolvedAttr[] {
  const result = new Map<string, ResolvedAttr>();
  const apply = (attr: Attr, line: number, macro?: string) => {
    if (attr.state === 'unspecified') result.delete(attr.name);
    else result.set(attr.name, { attr, line, macro });
  };
  for (const line of lines) {
    const rule = parsed.rules.find((r) => r.line === line);
    if (!rule) continue;
    for (const attr of rule.attrs) {
      apply(attr, line);
      const expansion =
        attr.state === 'set'
          ? attr.name === 'binary'
            ? BINARY
            : parsed.macros.get(attr.name)
          : undefined;
      for (const sub of expansion ?? []) apply(sub, line, attr.name);
    }
  }
  return [...result.values()].sort((a, b) => a.attr.name.localeCompare(b.attr.name));
}

/** Familles d'attributs qui changent le contenu indexé : un changement invite à renormaliser. */
const NORMALIZING = new Set(['text', 'eol', 'crlf', 'binary', 'filter', 'working-tree-encoding']);

/** Empreinte des règles qui touchent aux fins de ligne et aux filtres (LFS…). */
export function normalizingRules(text: string): string {
  const { rules, macros } = parseAttributes(text);
  const touches = (attrs: Attr[]) =>
    attrs.some(
      (a) =>
        NORMALIZING.has(a.name) || (macros.get(a.name) ?? []).some((m) => NORMALIZING.has(m.name)),
    );
  return rules
    .filter((r) => touches(r.attrs))
    .map((r) => `${r.pattern} ${r.attrs.map(attrText).join(' ')}`)
    .join('\n');
}

/** Aperçu (moteur de démo) : même logique que `attributes_preview` en Rust. */
export function previewAttributes(
  files: string[],
  text: string,
  probe: string | null,
  samples = 5,
): AttributesPreview {
  const sorted = [...files].sort();
  const { rules } = parseAttributes(text);
  const compiled = rules.map((rule) =>
    rule.pattern.startsWith('!') || rule.pattern.endsWith('/') ? null : globRegex(rule.pattern),
  );
  const matches = compiled.map((re) => (re ? sorted.filter((f) => re.test(f)) : []));
  const target = probe?.trim().replace(/^\/+/, '');
  return {
    rules: rules.map((rule, i) => ({
      line: rule.line,
      files: matches[i].length,
      samples: matches[i].slice(0, samples),
    })),
    files: sorted.length,
    probe: target ? rules.filter((_, i) => compiled[i]?.test(target)).map((rule) => rule.line) : [],
  };
}

/** Modèles proposés dans l'éditeur (libellés : `gitattributes.templates.<id>`). */
export const ATTRIBUTE_TEMPLATES = [
  { id: 'auto', rules: '* text=auto\n' },
  { id: 'unix', rules: '*.sh text eol=lf\n*.bash text eol=lf\n' },
  { id: 'windows', rules: '*.bat text eol=crlf\n*.cmd text eol=crlf\n*.ps1 text eol=crlf\n' },
  {
    id: 'dotnet',
    rules:
      '*.cs text diff=csharp\n*.razor text\n*.csproj text\n*.props text\n*.targets text\n*.sln text eol=crlf\n',
  },
  {
    id: 'web',
    rules:
      '*.ts text\n*.tsx text\n*.js text\n*.json text\n*.css text diff=css\n*.html text diff=html\n*.md text diff=markdown\n',
  },
  {
    id: 'images',
    rules:
      '*.png binary\n*.jpg binary\n*.jpeg binary\n*.gif binary\n*.ico binary\n*.webp binary\n*.pdf binary\n',
  },
  {
    id: 'lfs',
    rules:
      '*.psd filter=lfs diff=lfs merge=lfs -text\n*.zip filter=lfs diff=lfs merge=lfs -text\n*.mp4 filter=lfs diff=lfs merge=lfs -text\n',
  },
  {
    id: 'generated',
    rules: 'package-lock.json -diff linguist-generated\n*.min.js -diff linguist-generated\n',
  },
  { id: 'union', rules: 'CHANGELOG.md merge=union\n' },
  {
    id: 'export',
    rules: '/.github/** export-ignore\n.gitattributes export-ignore\n.gitignore export-ignore\n',
  },
] as const;

export type AttributeTemplateId = (typeof ATTRIBUTE_TEMPLATES)[number]['id'];
