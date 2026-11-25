/**
 * Markdown léger et sûr pour les issues et commentaires : titres, paragraphes, listes,
 * citations, blocs de code, code en ligne, gras, italique, barré et liens. Le résultat est
 * un arbre de données rendu en React (jamais de HTML brut injecté) ; le HTML présent dans
 * le texte reste du texte.
 *
 * Mode `document` (README d'un dépôt) : en plus, images (`![…](…)`, `<img>`), tableaux,
 * liens relatifs gardés tels quels (fichiers du dépôt, ancres `#titre`), et le HTML courant
 * des README ramené au Markdown (`<p align>`, `<a>`, `<h1>`, `<br>`, commentaires) : ses
 * balises sont lues, jamais injectées.
 */

export type Inline =
  | { kind: 'text'; text: string }
  | { kind: 'code'; text: string }
  | { kind: 'strong' | 'em' | 'del'; children: Inline[] }
  | { kind: 'link'; href: string; children: Inline[] }
  /** Mode `document` : `src` tel qu'écrit (adresse web, ou chemin du dépôt à résoudre). */
  | { kind: 'image'; src: string; alt: string; width?: number; height?: number };

/** Alignement d'une colonne de tableau. */
export type Align = 'left' | 'center' | 'right' | null;

export type Block =
  | { kind: 'heading'; level: number; content: Inline[] }
  | { kind: 'paragraph'; content: Inline[] }
  | { kind: 'code'; language: string; text: string }
  | { kind: 'quote'; blocks: Block[] }
  | {
      kind: 'list';
      ordered: boolean;
      start: number;
      items: { checked: boolean | null; content: Inline[] }[];
    }
  | { kind: 'rule' }
  | { kind: 'table'; align: Align[]; head: Inline[][]; rows: Inline[][][] };

const FENCE = /^\s*(```|~~~)\s*([\w+#.-]*)\s*$/;
const HEADING = /^\s{0,3}(#{1,6})\s+(.*?)\s*#*\s*$/;
const BULLET = /^\s{0,3}([-*+])\s+(.*)$/;
const ORDERED = /^\s{0,3}(\d{1,9})[.)]\s+(.*)$/;
const QUOTE = /^\s{0,3}>\s?(.*)$/;
const RULE = /^\s{0,3}([-*_])(\s*\1){2,}\s*$/;
const TASK = /^\[([ xX])\]\s+(.*)$/;
/** Ligne indentée de 4 espaces ou d'une tabulation (bloc de code, option `indentedCode`). */
const INDENTED = /^( {4}|\t)/;

export interface MarkdownOptions {
  /**
   * Lignes indentées (4 espaces, tabulation) en blocs de code, même au milieu d'un
   * paragraphe : messages de commit (traces de pile, tableaux alignés), écrits sans
   * penser au Markdown. Sans cette option, elles continuent le paragraphe.
   */
  indentedCode?: boolean;
  /** Document (README) : images, tableaux, HTML courant, liens relatifs (voir l'en-tête). */
  document?: boolean;
}

/** Options de l'analyse en ligne. */
interface InlineOptions {
  /** Images, et liens relatifs ou vers une ancre gardés tels quels. */
  document?: boolean;
}

/**
 * Adresse d'un lien : web ou courriel (pas de `javascript:`, `data:`…). Un lien relatif
 * (`/owner/repo/pull/3`, `../wiki`) est résolu par rapport à `base` (l'adresse de l'issue) ;
 * sans base, il n'est pas cliquable : sans cela, un clic n'ouvrirait rien.
 */
export function resolveHref(href: string, base?: string | null): string | null {
  const h = href.trim();
  if (/^(https?:\/\/|mailto:)/i.test(h)) return h;
  if (!h || !base || /^[a-z][a-z0-9+.-]*:/i.test(h)) return null;
  try {
    const url = new URL(h, base);
    return /^https?:$/.test(url.protocol) ? url.href : null;
  } catch {
    return null;
  }
}

export function parseMarkdown(
  source: string,
  base?: string | null,
  options: MarkdownOptions = {},
): Block[] {
  const text = source.replace(/\r\n?/g, '\n');
  const lines = (options.document ? htmlToMarkdown(text) : text).split('\n');
  const inline = (t: string) => parseInline(t, base, { document: options.document });
  const blocks: Block[] = [];
  let i = 0;
  const isBlockStart = (at: number) => {
    const line = lines[at];
    return (
      FENCE.test(line) ||
      HEADING.test(line) ||
      BULLET.test(line) ||
      ORDERED.test(line) ||
      QUOTE.test(line) ||
      RULE.test(line) ||
      (!!options.indentedCode && INDENTED.test(line)) ||
      (!!options.document && isTableStart(lines, at))
    );
  };

  while (i < lines.length) {
    const line = lines[i];
    if (!line.trim()) {
      i++;
      continue;
    }
    if (options.indentedCode && INDENTED.test(line)) {
      const body: string[] = [];
      // Lignes vides gardées entre deux lignes indentées, pas à la fin.
      while (i < lines.length && (INDENTED.test(lines[i]) || !lines[i].trim())) {
        body.push(lines[i++].replace(INDENTED, ''));
      }
      while (body.length && !body[body.length - 1].trim()) body.pop();
      blocks.push({ kind: 'code', language: '', text: body.join('\n') });
      continue;
    }
    const fence = FENCE.exec(line);
    if (fence) {
      const body: string[] = [];
      i++;
      while (i < lines.length && !lines[i].trim().startsWith(fence[1])) body.push(lines[i++]);
      i++;
      blocks.push({ kind: 'code', language: fence[2], text: body.join('\n') });
      continue;
    }
    if (options.document && isTableStart(lines, i)) {
      const cells = (row: string) => splitRow(row).map(inline);
      const head = cells(line);
      const align = splitRow(lines[i + 1]).map(alignOf);
      i += 2;
      const rows: Inline[][][] = [];
      while (i < lines.length && lines[i].includes('|') && lines[i].trim()) {
        rows.push(cells(lines[i++]));
      }
      blocks.push({ kind: 'table', align, head, rows });
      continue;
    }
    if (RULE.test(line)) {
      blocks.push({ kind: 'rule' });
      i++;
      continue;
    }
    const heading = HEADING.exec(line);
    if (heading) {
      blocks.push({
        kind: 'heading',
        level: heading[1].length,
        content: inline(heading[2]),
      });
      i++;
      continue;
    }
    if (QUOTE.test(line)) {
      const inner: string[] = [];
      while (i < lines.length && QUOTE.test(lines[i])) inner.push(QUOTE.exec(lines[i++])![1]);
      blocks.push({ kind: 'quote', blocks: parseMarkdown(inner.join('\n'), base, options) });
      continue;
    }
    const bullet = BULLET.exec(line);
    const ordered = ORDERED.exec(line);
    if (bullet || ordered) {
      const pattern = bullet ? BULLET : ORDERED;
      const items: { checked: boolean | null; content: Inline[] }[] = [];
      while (i < lines.length && pattern.test(lines[i])) {
        let text = pattern.exec(lines[i++])![2];
        // Lignes de continuation (indentées) rattachées à l'élément.
        while (i < lines.length && /^\s{2,}\S/.test(lines[i]) && !pattern.test(lines[i])) {
          text += ` ${lines[i++].trim()}`;
        }
        const task = TASK.exec(text);
        items.push({
          checked: task ? task[1] !== ' ' : null,
          content: inline(task ? task[2] : text),
        });
      }
      blocks.push({
        kind: 'list',
        ordered: !bullet,
        start: ordered ? Number(ordered[1]) : 1,
        items,
      });
      continue;
    }
    const paragraph: string[] = [];
    while (i < lines.length && lines[i].trim() && !isBlockStart(i)) {
      // Document : deux espaces en fin de ligne (ou `<br>`) gardés, c'est un saut forcé.
      const raw = lines[i++];
      paragraph.push(raw.trim() + (options.document && / {2,}$/.test(raw) ? '  ' : ''));
    }
    blocks.push({ kind: 'paragraph', content: inline(paragraph.join('\n')) });
  }
  return blocks;
}

/** Éléments en ligne : `code`, **gras**, *italique*, ~~barré~~, [lien](url), <url>. */
export function parseInline(
  text: string,
  base?: string | null,
  options: InlineOptions = {},
): Inline[] {
  const out: Inline[] = [];
  let buffer = '';
  const flush = () => {
    if (buffer) out.push({ kind: 'text', text: buffer });
    buffer = '';
  };
  let i = 0;
  while (i < text.length) {
    const rest = text.slice(i);
    const code = /^(`+)([\s\S]+?)\1(?!`)/.exec(rest);
    if (code) {
      flush();
      out.push({ kind: 'code', text: code[2].trim() });
      i += code[0].length;
      continue;
    }
    const image = options.document ? IMAGE.exec(rest) : null;
    if (image) {
      flush();
      // Taille d'un `<img width height>` gardée dans le titre (`htmlToMarkdown`).
      const size = /^width=(\d+)?,height=(\d+)?$/.exec(image[3] ?? '');
      const width = size?.[1] ? Number(size[1]) : undefined;
      const height = size?.[2] ? Number(size[2]) : undefined;
      out.push({
        kind: 'image',
        src: image[2],
        alt: image[1],
        ...(width ? { width } : {}),
        ...(height ? { height } : {}),
      });
      i += image[0].length;
      continue;
    }
    // Libellé : une image liée (badge `[![…](…)](…)`) compte comme un seul élément.
    const link = (options.document ? DOC_LINK : LINK).exec(rest);
    if (link) {
      const href = options.document ? documentHref(link[2], base) : resolveHref(link[2], base);
      const label = parseInline(link[1], base, options);
      flush();
      if (href) out.push({ kind: 'link', href, children: label });
      else out.push(...label);
      i += link[0].length;
      continue;
    }
    const auto = /^<(https?:\/\/[^>\s]+)>/.exec(rest);
    if (auto) {
      flush();
      out.push({ kind: 'link', href: auto[1], children: [{ kind: 'text', text: auto[1] }] });
      i += auto[0].length;
      continue;
    }
    // Gras : `__x__` comme `_x_`, pas collé à un mot ni suivi d'une extension
    // (`__init__.py`, `my__var__` restent du texte).
    const strong = /^(\*\*|__)(?=\S)([\s\S]+?\S)\1/.exec(rest);
    const after = strong ? text.slice(i + strong[0].length) : '';
    if (
      strong &&
      (strong[1] === '**' || (!/\w/.test(text[i - 1] ?? '') && !/^\.?\w/.test(after)))
    ) {
      flush();
      out.push({ kind: 'strong', children: parseInline(strong[2], base, options) });
      i += strong[0].length;
      continue;
    }
    const del = /^~~(?=\S)([\s\S]+?\S)~~/.exec(rest);
    if (del) {
      flush();
      out.push({ kind: 'del', children: parseInline(del[1], base, options) });
      i += del[0].length;
      continue;
    }
    // Italique : `_x_` seulement entre deux non-lettres, sans extension derrière
    // (snake_case et `__init__.py` restent du texte).
    const em = /^(\*|_)(?=\S)([\s\S]+?\S)\1(?!\w)/.exec(rest);
    if (
      em &&
      (em[1] === '*' ||
        (!/\w/.test(text[i - 1] ?? '') && !/^\.\w/.test(text.slice(i + em[0].length))))
    ) {
      flush();
      out.push({ kind: 'em', children: parseInline(em[2], base, options) });
      i += em[0].length;
      continue;
    }
    buffer += text[i++];
  }
  flush();
  return out;
}

const LINK = /^\[([^\]]+)\]\(([^)\s]+)(?:\s+"[^"]*")?\)/;
const IMAGE = /^!\[([^\]]*)\]\(\s*<?([^)\s>]+)>?(?:\s+"([^"]*)")?\s*\)/;
const DOC_LINK = /^\[((?:!\[[^\]]*\]\([^)]*\)|[^\]])+)\]\(\s*<?([^)\s>]+)>?(?:\s+"[^"]*")?\s*\)/;

/**
 * Lien d'un document : adresse web ou courriel, sinon gardé tel quel s'il est relatif
 * (`docs/guide.md`, `#installation`) pour que l'application l'ouvre dans le dépôt ; jamais
 * `javascript:`, `data:`…
 */
function documentHref(href: string, base?: string | null): string | null {
  const h = href.trim();
  const resolved = resolveHref(h, base);
  if (resolved) return resolved;
  return h && !/^[a-z][a-z0-9+.-]*:/i.test(h) && !h.startsWith('//') ? h : null;
}

/* ── Tableaux (mode document) ─────────────────────────────────────────────── */

const TABLE_SEPARATOR = /^\s*\|?\s*:?-{1,}:?\s*(\|\s*:?-{1,}:?\s*)*\|?\s*$/;

/** Ligne `at` : en-tête d'un tableau (une barre, puis une ligne de séparation `|---|`). */
function isTableStart(lines: string[], at: number) {
  const next = lines[at + 1];
  return (
    lines[at]?.includes('|') === true &&
    next !== undefined &&
    next.includes('-') &&
    TABLE_SEPARATOR.test(next) &&
    splitRow(lines[at]).length === splitRow(next).length
  );
}

/** Cellules d'une ligne de tableau (barres de bord facultatives, `\|` gardée). */
function splitRow(row: string): string[] {
  const trimmed = row
    .trim()
    .replace(/^\|/, '')
    .replace(/(?<!\\)\|$/, '');
  return trimmed.split(/(?<!\\)\|/).map((cell) => cell.trim().replace(/\\\|/g, '|'));
}

function alignOf(cell: string): Align {
  const left = cell.startsWith(':');
  const right = cell.endsWith(':');
  return left && right ? 'center' : right ? 'right' : left ? 'left' : null;
}

/* ── HTML courant des README (mode document) ──────────────────────────────── */

/** Valeur d'un attribut d'une balise (`src="…"`, `alt='…'`, `href=…`). */
function attribute(tag: string, name: string): string | null {
  const match = new RegExp(`\\b${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, 'i').exec(tag);
  return match ? (match[1] ?? match[2] ?? match[3] ?? null) : null;
}

/**
 * HTML d'un README ramené au Markdown, hors blocs de code : `<img>` en image, `<a href>` en
 * lien, `<h1>`…`<h6>` en titres, `<br>` en saut de ligne, commentaires et autres balises
 * retirés (leur texte reste). Rien n'est injecté : le résultat est relu comme du Markdown.
 */
export function htmlToMarkdown(text: string): string {
  const out: string[] = [];
  let fence: string | null = null;
  let comment = false;
  for (const raw of text.split('\n')) {
    const marker = /^\s*(```|~~~)/.exec(raw)?.[1];
    if (fence) {
      out.push(raw);
      if (marker === fence) fence = null;
      continue;
    }
    if (marker) {
      fence = marker;
      out.push(raw);
      continue;
    }
    let line = raw;
    // Commentaires, éventuellement sur plusieurs lignes.
    if (comment) {
      const end = line.indexOf('-->');
      if (end < 0) continue;
      line = line.slice(end + 3);
      comment = false;
    }
    line = line.replace(/<!--[\s\S]*?-->/g, '');
    const open = line.indexOf('<!--');
    if (open >= 0) {
      line = line.slice(0, open);
      comment = true;
    }
    // Hors code en ligne : les balises dans des `accents graves` restent du texte.
    line = line
      .split(/(`+[^`]*`+)/)
      .map((part, index) => (index % 2 ? part : convertTags(part)))
      .join('');
    out.push(line);
  }
  return out.join('\n');
}

function convertTags(part: string): string {
  return part
    .replace(/<img\b[^>]*>/gi, (tag) => {
      const src = attribute(tag, 'src');
      if (!src) return '';
      const alt = (attribute(tag, 'alt') ?? '').replace(/[[\]]/g, '');
      const width = /^\d+$/.exec(attribute(tag, 'width') ?? '')?.[0] ?? '';
      const height = /^\d+$/.exec(attribute(tag, 'height') ?? '')?.[0] ?? '';
      const size = width || height ? ` "width=${width},height=${height}"` : '';
      return `![${alt}](${src}${size})`;
    })
    .replace(
      /<h([1-6])\b[^>]*>([\s\S]*?)<\/h\1\s*>/gi,
      (_, level: string, inner: string) => `${'#'.repeat(Number(level))} ${inner.trim()}`,
    )
    .replace(/<a\b[^>]*>([\s\S]*?)<\/a\s*>/gi, (tag, inner: string) => {
      const href = attribute(tag, 'href');
      return href ? `[${inner.trim()}](${href})` : inner;
    })
    .replace(/<br\s*\/?>/gi, '  ')
    .replace(
      /<\/?(?:p|div|span|center|picture|source|details|summary|sup|sub|b|strong|i|em|kbd|code|a|h[1-6]|table|thead|tbody|tr|td|th|ul|ol|li|hr|br)\b[^>]*>/gi,
      (tag) => (/^<(?:hr)\b/i.test(tag) ? '\n---\n' : ''),
    );
}

/**
 * Identifiant d'un titre, comme GitHub : minuscules, ponctuation retirée, espaces en
 * tirets (`## Démarrage rapide !` → `démarrage-rapide-`).
 */
export function slugify(text: string): string {
  return text
    .trim()
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s_-]/gu, '')
    .replace(/\s/g, '-');
}

/** Texte brut d'éléments en ligne (identifiant d'un titre, texte de remplacement). */
export function plainText(content: Inline[]): string {
  return content
    .map((node) =>
      node.kind === 'text' || node.kind === 'code'
        ? node.text
        : node.kind === 'image'
          ? node.alt
          : plainText(node.children),
    )
    .join('');
}
