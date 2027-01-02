/**
 * Coloration syntaxique des diffs (Prism). Les jetons reçoivent des classes `syn-*` dont
 * les couleurs viennent du thème (`--syn-keyword`, `--syn-string`… dans themes.css).
 *
 * Un diff est découpé en lignes, mais une chaîne ou un commentaire peut en couvrir
 * plusieurs : on colore donc chaque bloc d'un seul tenant, côté ancien (contexte +
 * suppressions) et côté nouveau (contexte + ajouts), puis on redécoupe par ligne.
 */
import type { Hunk } from '../types';
import Prism from './prism';
import './languages';
import type { Token } from './tokens';

export { revealWhitespace, plainLines, type Token } from './tokens';

/** Extension ou nom de fichier → grammaire Prism. */
const BY_EXTENSION: Record<string, string> = {
  ts: 'typescript',
  mts: 'typescript',
  cts: 'typescript',
  tsx: 'tsx',
  js: 'javascript',
  mjs: 'javascript',
  cjs: 'javascript',
  jsx: 'jsx',
  json: 'json',
  jsonc: 'json',
  css: 'css',
  scss: 'scss',
  less: 'less',
  html: 'markup',
  htm: 'markup',
  xml: 'markup',
  svg: 'markup',
  xaml: 'markup',
  csproj: 'markup',
  props: 'markup',
  targets: 'markup',
  resx: 'markup',
  vue: 'markup',
  cs: 'csharp',
  cshtml: 'cshtml',
  razor: 'cshtml',
  c: 'c',
  h: 'c',
  cpp: 'cpp',
  cc: 'cpp',
  hpp: 'cpp',
  java: 'java',
  kt: 'kotlin',
  kts: 'kotlin',
  go: 'go',
  rs: 'rust',
  swift: 'swift',
  py: 'python',
  rb: 'ruby',
  lua: 'lua',
  php: 'php',
  md: 'markdown',
  markdown: 'markdown',
  yml: 'yaml',
  yaml: 'yaml',
  toml: 'toml',
  ini: 'ini',
  cfg: 'ini',
  editorconfig: 'ini',
  sql: 'sql',
  graphql: 'graphql',
  gql: 'graphql',
  sh: 'bash',
  bash: 'bash',
  zsh: 'bash',
  ps1: 'powershell',
  psm1: 'powershell',
};

const BY_NAME: Record<string, string> = {
  dockerfile: 'docker',
  makefile: 'bash',
  '.gitignore': 'ini',
  '.gitattributes': 'ini',
  '.env': 'bash',
};

export function languageOf(path: string): string | null {
  const name = path.split('/').pop()?.toLowerCase() ?? '';
  const language = BY_NAME[name] ?? BY_EXTENSION[name.split('.').pop() ?? ''];
  return language && Prism.languages[language] ? language : null;
}

/** Type de jeton Prism → classe du thème. */
const CLASSES: Record<string, string> = {
  keyword: 'syn-keyword',
  'control-flow': 'syn-keyword',
  important: 'syn-keyword',
  atrule: 'syn-keyword',
  selector: 'syn-keyword',
  string: 'syn-string',
  char: 'syn-string',
  'template-string': 'syn-string',
  'attr-value': 'syn-string',
  regex: 'syn-string',
  inserted: 'syn-string',
  number: 'syn-number',
  boolean: 'syn-number',
  unit: 'syn-number',
  comment: 'syn-comment',
  prolog: 'syn-comment',
  doctype: 'syn-comment',
  cdata: 'syn-comment',
  'class-name': 'syn-type',
  builtin: 'syn-type',
  namespace: 'syn-type',
  'type-annotation': 'syn-type',
  function: 'syn-method',
  'function-variable': 'syn-method',
  method: 'syn-method',
  macro: 'syn-method',
  property: 'syn-key',
  'attr-name': 'syn-key',
  tag: 'syn-key',
  key: 'syn-key',
  constant: 'syn-constant',
  symbol: 'syn-constant',
  variable: 'syn-constant',
  entity: 'syn-constant',
  deleted: 'syn-constant',
  url: 'syn-path',
  directive: 'syn-type',
  annotation: 'syn-type',
  decorator: 'syn-type',
  punctuation: 'syn-punct',
  operator: 'syn-punct',
};

function classOf(token: Prism.Token): string | undefined {
  const aliases = Array.isArray(token.alias) ? token.alias : token.alias ? [token.alias] : [];
  for (const type of [token.type, ...aliases]) {
    const cls = CLASSES[type];
    if (cls) return cls;
  }
  return undefined;
}

/** Aplatit l'arbre de jetons : le type le plus intérieur connu l'emporte. */
function flatten(stream: Prism.TokenStream, inherited: string, out: Token[]) {
  if (typeof stream === 'string') {
    out.push({ text: stream, cls: inherited });
    return;
  }
  if (Array.isArray(stream)) {
    for (const item of stream) flatten(item, inherited, out);
    return;
  }
  // Dans une chaîne ou un commentaire, la ponctuation (guillemets, `${`) garde leur couleur.
  const own = classOf(stream);
  const keep = own === 'syn-punct' && (inherited === 'syn-string' || inherited === 'syn-comment');
  flatten(stream.content, keep ? inherited : (own ?? inherited), out);
}

/**
 * Au-delà, on ne colore pas (lisibilité gardée, pas de ralentissement) : Prism découpe tout
 * le texte d'un trait sur le fil de l'interface, à 3 ou 4 Mo par seconde (un fichier généré
 * de 100 000 lignes ouvert dans l'explorateur ou le blame la figeait plus d'une seconde).
 */
const MAX_HIGHLIGHT_LINES = 20_000;
const MAX_HIGHLIGHT_CHARS = 1_000_000;

/** Lignes trop nombreuses ou trop longues pour être colorées. */
function tooLong(lines: string[]): boolean {
  if (lines.length > MAX_HIGHLIGHT_LINES) return true;
  let chars = 0;
  for (const line of lines) {
    chars += line.length;
    if (chars > MAX_HIGHLIGHT_CHARS) return true;
  }
  return false;
}

/**
 * Budget de coloration d'une vue qui colore plusieurs blocs d'un coup (tous ceux d'un diff,
 * tous les fichiers d'une pull request) : `allows(bloc)` le consomme et répond faux une fois
 * épuisé ; les blocs suivants restent en texte brut.
 */
export function highlightBudget(limit = MAX_HIGHLIGHT_CHARS) {
  let spent = 0;
  return {
    allows(hunk: Hunk): boolean {
      if (spent > limit) return false;
      for (const line of hunk.lines) spent += line.text.length;
      return spent <= limit;
    },
  };
}

/** Colore un texte et le redécoupe en lignes de jetons (texte brut s'il est trop long). */
export function highlightLines(lines: string[], language: string | null): Token[][] {
  const grammar = language ? Prism.languages[language] : undefined;
  if (!grammar || tooLong(lines)) return lines.map((text) => [{ text, cls: '' }]);
  const tokens: Token[] = [];
  flatten(Prism.tokenize(lines.join('\n'), grammar), '', tokens);
  const result: Token[][] = [[]];
  for (const token of tokens) {
    const parts = token.text.split('\n');
    parts.forEach((part, i) => {
      if (i > 0) result.push([]);
      if (part) result[result.length - 1].push({ text: part, cls: token.cls });
    });
  }
  while (result.length < lines.length) result.push([]);
  return result;
}

/**
 * Jetons de chaque ligne d'un bloc, alignés sur `hunk.lines` : les lignes supprimées
 * viennent du côté ancien, les ajoutées et le contexte du côté nouveau.
 */
export function highlightHunk(hunk: Hunk, language: string | null): Token[][] {
  if (!language || hunk.lines.length > MAX_HIGHLIGHT_LINES) {
    return hunk.lines.map((l) => [{ text: l.text, cls: '' }]);
  }
  const oldIndexes: number[] = [];
  const newIndexes: number[] = [];
  hunk.lines.forEach((line, i) => {
    if (line.kind === 'del' || line.kind === 'context') oldIndexes.push(i);
    if (line.kind === 'add' || line.kind === 'context') newIndexes.push(i);
  });
  const oldTokens = highlightLines(
    oldIndexes.map((i) => hunk.lines[i].text),
    language,
  );
  const newTokens = highlightLines(
    newIndexes.map((i) => hunk.lines[i].text),
    language,
  );
  const result: Token[][] = hunk.lines.map((l) => [{ text: l.text, cls: '' }]);
  oldIndexes.forEach((lineIndex, k) => {
    if (hunk.lines[lineIndex].kind === 'del') result[lineIndex] = oldTokens[k];
  });
  newIndexes.forEach((lineIndex, k) => {
    result[lineIndex] = newTokens[k];
  });
  return result;
}
