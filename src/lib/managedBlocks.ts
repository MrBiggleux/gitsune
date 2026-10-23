/**
 * Blocs gérés par les sources partagées dans les fichiers d'instructions (AGENTS.md,
 * CLAUDE.md…), même format que le moteur (crates/gitsune-core/src/repo_sources.rs) :
 *
 * ```text
 * <!-- gitsune:begin <source>/<nom>@<version> -->
 * …contenu…
 * <!-- gitsune:end <source>/<nom> -->
 * ```
 *
 * Utilisé par le moteur de démo et par l'éditeur de la page « Assistants IA » (alerte quand
 * on modifie l'intérieur d'un bloc). Sans dépendance : le moteur de démo l'importe (voir la
 * règle de découpage dans CLAUDE.md).
 */

export interface ManagedBlock {
  /** `<source>/<nom>`. */
  key: string;
  version: string;
  /** Lignes (0-indexées) des balises d'ouverture et de fermeture. */
  startLine: number;
  endLine: number;
  /** Positions dans le texte : bloc entier (balises comprises) et contenu seul. */
  start: number;
  end: number;
  contentStart: number;
  contentEnd: number;
}

const BEGIN = '<!-- gitsune:begin ';
const END = '<!-- gitsune:end ';

/** Blocs du texte ; `null` si les balises sont mal formées (jamais de réparation). */
export function findBlocks(text: string): ManagedBlock[] | null {
  const blocks: ManagedBlock[] = [];
  let open: { key: string; version: string; start: number; line: number; content: number } | null =
    null;
  let pos = 0;
  const lines = text.split(/(?<=\n)/);
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const start = pos;
    pos += line.length;
    const trimmed = line.trim();
    if (trimmed.startsWith(BEGIN.trim())) {
      const inner = trimmed.slice(BEGIN.trim().length).trim();
      if (!inner.endsWith('-->') || open) return null;
      const body = inner.slice(0, -3).trim();
      const at = body.lastIndexOf('@');
      const key = at >= 0 ? body.slice(0, at) : body;
      if (!key) return null;
      open = { key, version: at >= 0 ? body.slice(at + 1) : '', start, line: i, content: pos };
    } else if (trimmed.startsWith(END.trim())) {
      const inner = trimmed.slice(END.trim().length).trim();
      if (!inner.endsWith('-->') || !open || inner.slice(0, -3).trim() !== open.key) return null;
      blocks.push({
        key: open.key,
        version: open.version,
        startLine: open.line,
        endLine: i,
        start: open.start,
        end: pos,
        contentStart: open.content,
        contentEnd: start,
      });
      open = null;
    }
  }
  return open ? null : blocks;
}

const normalize = (text: string) => text.replace(/\r\n/g, '\n').trimEnd();

/** Contenu d'un bloc, normalisé (sauts de ligne `\n`, blancs de fin ôtés). */
export const blockContent = (text: string, block: ManagedBlock) =>
  normalize(text.slice(block.contentStart, block.contentEnd));

const usesCrlf = (text: string) => {
  const crlf = (text.match(/\r\n/g) ?? []).length;
  return crlf > 0 && crlf * 2 >= (text.match(/\n/g) ?? []).length;
};

function render(key: string, version: string, content: string, crlf: boolean) {
  const body = normalize(content);
  const out = `${BEGIN}${key}@${version} -->\n${body ? `${body}\n` : ''}${END}${key} -->\n`;
  return crlf ? out.replace(/\n/g, '\r\n') : out;
}

/** Ajoute (en fin, après une ligne vide) ou remplace le bloc ; `null` si mal formé. */
export function upsertBlock(
  text: string,
  key: string,
  version: string,
  content: string,
): string | null {
  const blocks = findBlocks(text);
  if (!blocks) return null;
  const crlf = usesCrlf(text);
  const rendered = render(key, version, content, crlf);
  const found = blocks.find((b) => b.key === key);
  if (found) return text.slice(0, found.start) + rendered + text.slice(found.end);
  const nl = crlf ? '\r\n' : '\n';
  let out = text;
  if (out) {
    if (!out.endsWith('\n')) out += nl;
    if (!out.endsWith(nl + nl) && out.trim()) out += nl;
  }
  return out + rendered;
}

/** Retire le bloc et la ligne vide qui le précède ; `null` si mal formé. */
export function removeBlock(text: string, key: string): string | null {
  const blocks = findBlocks(text);
  if (!blocks) return null;
  const found = blocks.find((b) => b.key === key);
  if (!found) return text;
  let before = text.slice(0, found.start);
  if (before.endsWith('\r\n\r\n')) before = before.slice(0, -2);
  else if (before.endsWith('\n\n')) before = before.slice(0, -1);
  return before + text.slice(found.end);
}

/**
 * Blocs dont le contenu diffère entre deux versions d'un texte (édition dans un bloc
 * géré : l'éditeur prévient qu'elle sera vue comme un conflit à la prochaine mise à jour).
 */
export function editedBlocks(saved: string, draft: string): string[] {
  const before = findBlocks(saved) ?? [];
  const after = findBlocks(draft);
  if (!after) return before.map((b) => b.key);
  return before
    .filter((b) => {
      const now = after.find((a) => a.key === b.key);
      return !now || blockContent(saved, b) !== blockContent(draft, now);
    })
    .map((b) => b.key);
}

/** Empreinte FNV-1a 64 bits (hexadécimal), comme le moteur (octets UTF-8). */
export function hashText(text: string): string {
  let hash = 0xcbf29ce484222325n;
  for (const byte of new TextEncoder().encode(text)) {
    hash ^= BigInt(byte);
    hash = (hash * 0x100000001b3n) & 0xffffffffffffffffn;
  }
  return hash.toString(16).padStart(16, '0');
}
