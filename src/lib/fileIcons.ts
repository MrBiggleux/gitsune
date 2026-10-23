/**
 * Icône d'un fichier d'après son nom : une forme (code, image, configuration…) et une teinte
 * (couleur habituelle du langage). Les teintes sont des variables du thème (`--ft-*` dans
 * themes.css), déclinées pour les familles claire et sombre.
 */

export type FileIconKind =
  | 'code'
  | 'braces'
  | 'markup'
  | 'style'
  | 'image'
  | 'video'
  | 'audio'
  | 'archive'
  | 'text'
  | 'doc'
  | 'table'
  | 'config'
  | 'lock'
  | 'key'
  | 'terminal'
  | 'database'
  | 'font'
  | 'git'
  | 'package'
  | 'test'
  | 'file';

export type FileIconTone =
  'blue' | 'cyan' | 'green' | 'yellow' | 'orange' | 'red' | 'pink' | 'purple' | 'grey';

export interface FileIcon {
  kind: FileIconKind;
  tone: FileIconTone;
}

const icon = (kind: FileIconKind, tone: FileIconTone): FileIcon => ({ kind, tone });

/** Noms de fichiers reconnus tels quels (en minuscules). */
const NAMES: Record<string, FileIcon> = {
  'package.json': icon('package', 'red'),
  'cargo.toml': icon('package', 'orange'),
  'go.mod': icon('package', 'cyan'),
  'pom.xml': icon('package', 'orange'),
  'build.gradle': icon('package', 'green'),
  'build.gradle.kts': icon('package', 'purple'),
  gemfile: icon('package', 'red'),
  'requirements.txt': icon('package', 'blue'),
  'pyproject.toml': icon('package', 'blue'),
  'composer.json': icon('package', 'purple'),
  'nuget.config': icon('package', 'blue'),
  'directory.packages.props': icon('package', 'blue'),
  'package-lock.json': icon('lock', 'grey'),
  'yarn.lock': icon('lock', 'grey'),
  'pnpm-lock.yaml': icon('lock', 'grey'),
  'cargo.lock': icon('lock', 'grey'),
  'composer.lock': icon('lock', 'grey'),
  'gemfile.lock': icon('lock', 'grey'),
  'poetry.lock': icon('lock', 'grey'),
  'go.sum': icon('lock', 'grey'),
  'bun.lockb': icon('lock', 'grey'),
  dockerfile: icon('config', 'blue'),
  'docker-compose.yml': icon('config', 'blue'),
  'docker-compose.yaml': icon('config', 'blue'),
  makefile: icon('terminal', 'orange'),
  license: icon('doc', 'yellow'),
  'license.md': icon('doc', 'yellow'),
  'license.txt': icon('doc', 'yellow'),
  copying: icon('doc', 'yellow'),
  readme: icon('doc', 'blue'),
  '.gitignore': icon('git', 'orange'),
  '.gitattributes': icon('git', 'orange'),
  '.gitmodules': icon('git', 'orange'),
  '.gitkeep': icon('git', 'orange'),
  '.mailmap': icon('git', 'orange'),
  '.editorconfig': icon('config', 'grey'),
  '.npmrc': icon('config', 'red'),
  '.nvmrc': icon('config', 'green'),
  '.prettierrc': icon('config', 'pink'),
  '.prettierignore': icon('config', 'pink'),
  '.eslintrc': icon('config', 'purple'),
  '.dockerignore': icon('config', 'blue'),
  '.env': icon('key', 'yellow'),
};

/** Fichiers de test : `*.test.ts`, `*.spec.js`, `*_test.go`… */
const TEST = /(\.(test|spec)\.[a-z0-9]+$)|(_test\.(go|py|rs)$)|(^test_.*\.py$)/;

/** Extensions (sans le point, en minuscules). */
const EXTENSIONS: Record<string, FileIcon> = {
  // Langages
  ts: icon('code', 'blue'),
  mts: icon('code', 'blue'),
  cts: icon('code', 'blue'),
  tsx: icon('code', 'cyan'),
  js: icon('code', 'yellow'),
  mjs: icon('code', 'yellow'),
  cjs: icon('code', 'yellow'),
  jsx: icon('code', 'cyan'),
  cs: icon('code', 'purple'),
  csx: icon('code', 'purple'),
  fs: icon('code', 'cyan'),
  vb: icon('code', 'blue'),
  java: icon('code', 'red'),
  kt: icon('code', 'purple'),
  kts: icon('code', 'purple'),
  scala: icon('code', 'red'),
  go: icon('code', 'cyan'),
  rs: icon('code', 'orange'),
  swift: icon('code', 'orange'),
  py: icon('code', 'blue'),
  rb: icon('code', 'red'),
  php: icon('code', 'purple'),
  lua: icon('code', 'blue'),
  dart: icon('code', 'cyan'),
  c: icon('code', 'blue'),
  h: icon('code', 'purple'),
  cpp: icon('code', 'blue'),
  cc: icon('code', 'blue'),
  cxx: icon('code', 'blue'),
  hpp: icon('code', 'purple'),
  m: icon('code', 'blue'),
  r: icon('code', 'blue'),
  ex: icon('code', 'purple'),
  exs: icon('code', 'purple'),
  erl: icon('code', 'red'),
  hs: icon('code', 'purple'),
  clj: icon('code', 'green'),
  vue: icon('markup', 'green'),
  svelte: icon('markup', 'orange'),
  astro: icon('markup', 'orange'),
  // Balisage et styles
  html: icon('markup', 'orange'),
  htm: icon('markup', 'orange'),
  cshtml: icon('markup', 'purple'),
  razor: icon('markup', 'purple'),
  xml: icon('markup', 'orange'),
  xaml: icon('markup', 'blue'),
  axaml: icon('markup', 'purple'),
  css: icon('style', 'blue'),
  scss: icon('style', 'pink'),
  sass: icon('style', 'pink'),
  less: icon('style', 'blue'),
  styl: icon('style', 'green'),
  // Données et configuration
  json: icon('braces', 'yellow'),
  jsonc: icon('braces', 'yellow'),
  json5: icon('braces', 'yellow'),
  yml: icon('config', 'red'),
  yaml: icon('config', 'red'),
  toml: icon('config', 'grey'),
  ini: icon('config', 'grey'),
  cfg: icon('config', 'grey'),
  conf: icon('config', 'grey'),
  config: icon('config', 'grey'),
  properties: icon('config', 'grey'),
  props: icon('config', 'blue'),
  targets: icon('config', 'blue'),
  csproj: icon('config', 'purple'),
  fsproj: icon('config', 'cyan'),
  vbproj: icon('config', 'blue'),
  sln: icon('config', 'purple'),
  slnx: icon('config', 'purple'),
  env: icon('key', 'yellow'),
  pem: icon('key', 'green'),
  key: icon('key', 'green'),
  crt: icon('key', 'green'),
  pub: icon('key', 'green'),
  lock: icon('lock', 'grey'),
  graphql: icon('braces', 'pink'),
  gql: icon('braces', 'pink'),
  proto: icon('braces', 'cyan'),
  sql: icon('database', 'orange'),
  db: icon('database', 'grey'),
  sqlite: icon('database', 'blue'),
  csv: icon('table', 'green'),
  tsv: icon('table', 'green'),
  xlsx: icon('table', 'green'),
  xls: icon('table', 'green'),
  // Scripts
  sh: icon('terminal', 'green'),
  bash: icon('terminal', 'green'),
  zsh: icon('terminal', 'green'),
  fish: icon('terminal', 'green'),
  ps1: icon('terminal', 'blue'),
  psm1: icon('terminal', 'blue'),
  bat: icon('terminal', 'grey'),
  cmd: icon('terminal', 'grey'),
  // Documents
  md: icon('doc', 'blue'),
  mdx: icon('doc', 'yellow'),
  markdown: icon('doc', 'blue'),
  rst: icon('doc', 'grey'),
  adoc: icon('doc', 'red'),
  txt: icon('text', 'grey'),
  log: icon('text', 'grey'),
  pdf: icon('doc', 'red'),
  doc: icon('doc', 'blue'),
  docx: icon('doc', 'blue'),
  // Médias
  png: icon('image', 'purple'),
  jpg: icon('image', 'purple'),
  jpeg: icon('image', 'purple'),
  gif: icon('image', 'purple'),
  webp: icon('image', 'purple'),
  avif: icon('image', 'purple'),
  bmp: icon('image', 'purple'),
  ico: icon('image', 'yellow'),
  icns: icon('image', 'yellow'),
  svg: icon('image', 'orange'),
  psd: icon('image', 'blue'),
  mp4: icon('video', 'pink'),
  m4v: icon('video', 'pink'),
  webm: icon('video', 'pink'),
  mov: icon('video', 'pink'),
  avi: icon('video', 'pink'),
  mkv: icon('video', 'pink'),
  mp3: icon('audio', 'cyan'),
  wav: icon('audio', 'cyan'),
  ogg: icon('audio', 'cyan'),
  flac: icon('audio', 'cyan'),
  ttf: icon('font', 'red'),
  otf: icon('font', 'red'),
  woff: icon('font', 'red'),
  woff2: icon('font', 'red'),
  // Archives et binaires
  zip: icon('archive', 'yellow'),
  gz: icon('archive', 'yellow'),
  tgz: icon('archive', 'yellow'),
  tar: icon('archive', 'yellow'),
  '7z': icon('archive', 'yellow'),
  rar: icon('archive', 'yellow'),
  jar: icon('archive', 'red'),
  nupkg: icon('archive', 'blue'),
  dll: icon('file', 'purple'),
  exe: icon('file', 'green'),
};

const DEFAULT = icon('file', 'grey');

/** Icône d'un fichier (nom seul ou chemin complet). */
export function fileIcon(path: string): FileIcon {
  const name = path.slice(path.lastIndexOf('/') + 1).toLowerCase();
  const named = NAMES[name] ?? (name.startsWith('.env.') ? NAMES['.env'] : undefined);
  if (named) return named;
  if (name.startsWith('readme.')) return NAMES.readme;
  if (name.startsWith('license.') || name.startsWith('licence.')) return NAMES.license;
  if (name.startsWith('dockerfile.') || name.endsWith('.dockerfile')) return NAMES.dockerfile;
  if (name.startsWith('.eslintrc') || name.startsWith('eslint.config.')) return NAMES['.eslintrc'];
  if (name.startsWith('.prettierrc') || name.startsWith('prettier.config.')) {
    return NAMES['.prettierrc'];
  }
  if (name.endsWith('.d.ts')) return icon('code', 'grey');
  if (TEST.test(name))
    return icon('test', EXTENSIONS[name.split('.').pop() ?? '']?.tone ?? 'green');
  const dot = name.lastIndexOf('.');
  return (dot > 0 && EXTENSIONS[name.slice(dot + 1)]) || DEFAULT;
}
