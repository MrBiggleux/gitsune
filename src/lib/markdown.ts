/**
 * Markdown léger et sûr pour les issues et commentaires : titres, paragraphes, listes,
 * citations, blocs de code, code en ligne, gras, italique, barré et liens. Le résultat est
 * un arbre de données rendu en React (jamais de HTML brut injecté) ; le HTML présent dans
 * le texte reste du texte.
 */

export type Inline =
  | { kind: 'text'; text: string }
  | { kind: 'code'; text: string }
  | { kind: 'strong' | 'em' | 'del'; children: Inline[] }
  | { kind: 'link'; href: string; children: Inline[] };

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
  | { kind: 'rule' };

const FENCE = /^\s*(```|~~~)\s*([\w+#.-]*)\s*$/;
const HEADING = /^\s{0,3}(#{1,6})\s+(.*?)\s*#*\s*$/;
const BULLET = /^\s{0,3}([-*+])\s+(.*)$/;
const ORDERED = /^\s{0,3}(\d{1,9})[.)]\s+(.*)$/;
const QUOTE = /^\s{0,3}>\s?(.*)$/;
const RULE = /^\s{0,3}([-*_])(\s*\1){2,}\s*$/;
const TASK = /^\[([ xX])\]\s+(.*)$/;

/** Adresses acceptées pour un lien : web et courriel (pas de `javascript:`…). */
const safeHref = (href: string) =>
  /^(https?:\/\/|mailto:)/i.test(href.trim()) ? href.trim() : null;

export function parseMarkdown(source: string): Block[] {
  const lines = source.replace(/\r\n?/g, '\n').split('\n');
  const blocks: Block[] = [];
  let i = 0;
  const isBlockStart = (line: string) =>
    FENCE.test(line) ||
    HEADING.test(line) ||
    BULLET.test(line) ||
    ORDERED.test(line) ||
    QUOTE.test(line) ||
    RULE.test(line);

  while (i < lines.length) {
    const line = lines[i];
    if (!line.trim()) {
      i++;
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
    if (RULE.test(line)) {
      blocks.push({ kind: 'rule' });
      i++;
      continue;
    }
    const heading = HEADING.exec(line);
    if (heading) {
      blocks.push({ kind: 'heading', level: heading[1].length, content: parseInline(heading[2]) });
      i++;
      continue;
    }
    if (QUOTE.test(line)) {
      const inner: string[] = [];
      while (i < lines.length && QUOTE.test(lines[i])) inner.push(QUOTE.exec(lines[i++])![1]);
      blocks.push({ kind: 'quote', blocks: parseMarkdown(inner.join('\n')) });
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
          content: parseInline(task ? task[2] : text),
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
    while (i < lines.length && lines[i].trim() && !isBlockStart(lines[i])) {
      paragraph.push(lines[i++].trim());
    }
    blocks.push({ kind: 'paragraph', content: parseInline(paragraph.join('\n')) });
  }
  return blocks;
}

/** Éléments en ligne : `code`, **gras**, *italique*, ~~barré~~, [lien](url), <url>. */
export function parseInline(text: string): Inline[] {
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
    const link = /^\[([^\]]+)\]\(([^)\s]+)(?:\s+"[^"]*")?\)/.exec(rest);
    if (link) {
      const href = safeHref(link[2]);
      flush();
      if (href) out.push({ kind: 'link', href, children: parseInline(link[1]) });
      else out.push(...parseInline(link[1]));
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
    const strong = /^(\*\*|__)(?=\S)([\s\S]+?\S)\1/.exec(rest);
    if (strong) {
      flush();
      out.push({ kind: 'strong', children: parseInline(strong[2]) });
      i += strong[0].length;
      continue;
    }
    const del = /^~~(?=\S)([\s\S]+?\S)~~/.exec(rest);
    if (del) {
      flush();
      out.push({ kind: 'del', children: parseInline(del[1]) });
      i += del[0].length;
      continue;
    }
    // Italique : `_x_` seulement entre deux non-lettres (snake_case reste du texte).
    const em = /^(\*|_)(?=\S)([\s\S]+?\S)\1(?!\w)/.exec(rest);
    if (em && (em[1] === '*' || !/\w/.test(text[i - 1] ?? ''))) {
      flush();
      out.push({ kind: 'em', children: parseInline(em[2]) });
      i += em[0].length;
      continue;
    }
    buffer += text[i++];
  }
  flush();
  return out;
}
