/**
 * Issues mentionnées dans un message de commit : `#12`, `owner/depot#12`, `GH-12`, `AB#123`
 * et les URL d'issues. Le moteur Rust fait ce travail (crates/gitsune-core/src/mentions.rs)
 * et renvoie `CommitSummary.issues` ; ce portage sert au moteur de démo, avec les mêmes
 * règles, et aux petites fonctions d'affichage de la colonne « Issues » du graphe.
 */
import type { HostedRepo, IssueMention, IssueMentionKind } from './types';

const MAX_DIGITS = 7;
const CLOSING = new Set([
  'close',
  'closes',
  'closed',
  'fix',
  'fixes',
  'fixed',
  'resolve',
  'resolves',
  'resolved',
]);

const isWord = (c: string | undefined) => !!c && /[A-Za-z0-9_]/.test(c);
const isPath = (c: string | undefined) => !!c && /[A-Za-z0-9_./-]/.test(c);
const isDigit = (c: string | undefined) => !!c && c >= '0' && c <= '9';
const endsUrl = (c: string) => /[\s)>\]"'<]/.test(c);

/** Numéro qui commence en `start` : chiffres seuls (1 à 7), suivis d'une fin de mot. */
function numberAt(text: string, start: number): [number, number] | null {
  let end = start;
  while (isDigit(text[end])) end++;
  const digits = end - start;
  if (digits === 0 || digits > MAX_DIGITS || isWord(text[end])) return null;
  const number = Number(text.slice(start, end));
  return number > 0 ? [number, end] : null;
}

/** Un mot-clé de fermeture précède-t-il la mention (espaces et `:` permis entre les deux) ? */
function closesBefore(text: string, start: number): boolean {
  let end = start;
  while (end > 0 && /[ \t:]/.test(text[end - 1])) end--;
  if (end === start) return false;
  let begin = end;
  while (begin > 0 && /[A-Za-z]/.test(text[begin - 1])) begin--;
  if (begin > 0 && isWord(text[begin - 1])) return false;
  return CLOSING.has(text.slice(begin, end).toLowerCase());
}

/** Mention d'une URL d'issue, ou `null` (autre lien : ignoré). */
export function fromUrl(url: string): [number, string | null, IssueMentionKind] | null {
  const rest = url.split('://')[1];
  const slash = rest?.indexOf('/') ?? -1;
  if (!rest || slash < 0) return null;
  const path = rest.slice(slash + 1).split(/[?#]/)[0];
  const digits = (s: string) => {
    const v = s.replace(/\/+$/, '');
    return v && v.length <= MAX_DIGITS && /^\d+$/.test(v) && Number(v) > 0 ? Number(v) : null;
  };
  const azure = path.split('/_workitems/edit/');
  if (azure.length > 1) {
    const n = digits(azure[1]);
    return n ? [n, null, 'azure'] : null;
  }
  const at = path.lastIndexOf('/issues/');
  if (at < 0) return null;
  const n = digits(path.slice(at + '/issues/'.length));
  if (!n) return null;
  let repo = path.slice(0, at);
  if (repo.endsWith('/-')) repo = repo.slice(0, -2);
  repo = repo.replace(/^\/+|\/+$/g, '');
  return [n, repo.includes('/') ? repo : null, 'hash'];
}

/** Mentions d'un message, sans doublon (dans l'ordre d'apparition). */
export function issueMentions(message: string): IssueMention[] {
  const found: IssueMention[] = [];
  const push = (number: number, repo: string | null, kind: IssueMentionKind, closes: boolean) => {
    const same = found.find(
      (m) => m.number === number && m.repo === repo && (m.kind === 'azure') === (kind === 'azure'),
    );
    if (same) same.closes ||= closes;
    else found.push({ number, repo, kind, closes });
  };
  const boundary = (i: number) => i === 0 || !isWord(message[i - 1]);
  let i = 0;
  while (i < message.length) {
    const c = message[i];
    if ((c === 'h' || c === 'H') && boundary(i) && /^https?:\/\//i.test(message.slice(i, i + 8))) {
      let end = i;
      while (end < message.length && !endsUrl(message[end])) end++;
      const url = fromUrl(message.slice(i, end));
      if (url) push(url[0], url[1], url[2], closesBefore(message, i));
      i = end;
      continue;
    }
    if (
      (c === 'G' || c === 'g') &&
      boundary(i) &&
      message[i + 1]?.toLowerCase() === 'h' &&
      message[i + 2] === '-'
    ) {
      const n = numberAt(message, i + 3);
      if (n) {
        push(n[0], null, 'github', closesBefore(message, i));
        i = n[1];
        continue;
      }
    }
    if (c === '#') {
      const n = numberAt(message, i + 1);
      if (!n) {
        i++;
        continue;
      }
      const [number, end] = n;
      const prev = message[i - 1];
      if (prev === undefined) push(number, null, 'hash', false);
      else if (!isWord(prev) && prev !== '&' && prev !== '/')
        push(number, null, 'hash', closesBefore(message, i));
      else if (i >= 2 && message.slice(i - 2, i).toLowerCase() === 'ab' && boundary(i - 2))
        push(number, null, 'azure', closesBefore(message, i - 2));
      else {
        let start = i;
        while (start > 0 && isPath(message[start - 1])) start--;
        const path = message.slice(start, i);
        const valid =
          path.includes('/') &&
          !path.startsWith('/') &&
          !path.endsWith('/') &&
          !path.includes('//') &&
          (start === 0 || message[start - 1] !== ':');
        if (valid) push(number, path, 'hash', closesBefore(message, start));
      }
      i = end;
      continue;
    }
    i++;
  }
  return found;
}

/**
 * Numéro de la mention dans le suivi du dépôt courant, ou `null` (autre dépôt, autre
 * hébergeur) : seules ces mentions ont un titre et un état lus chez l'hébergeur.
 */
export function localNumber(mention: IssueMention, hosted: HostedRepo | null): number | null {
  if (!hosted) return null;
  if (mention.repo) {
    const own = `${hosted.owner}/${hosted.name}`.toLowerCase();
    if (mention.repo.toLowerCase() !== own) return null;
  }
  if (hosted.provider === 'azure') return mention.kind === 'azure' ? mention.number : null;
  if (mention.kind === 'github' && hosted.provider !== 'github') return null;
  return mention.kind === 'azure' ? null : mention.number;
}

/** Texte d'une pastille : `#12`, `AB#123` (hors Azure), `depot#12` (autre dépôt). */
export function mentionText(mention: IssueMention, local: boolean): string {
  if (local) return `#${mention.number}`;
  if (mention.kind === 'azure') return `AB#${mention.number}`;
  if (mention.kind === 'github') return `GH-${mention.number}`;
  const name = mention.repo?.split('/').pop();
  return name ? `${name}#${mention.number}` : `#${mention.number}`;
}

/** Adresse web d'une mention (issue du dépôt courant ou d'un autre dépôt du même hôte). */
export function mentionUrl(mention: IssueMention, hosted: HostedRepo | null): string | null {
  if (!hosted) return null;
  const n = mention.number;
  const local = localNumber(mention, hosted);
  const web = hosted.webUrl.replace(/\/$/, '');
  if (local !== null) {
    switch (hosted.provider) {
      case 'github':
      case 'bitbucket':
        return `${web}/issues/${n}`;
      case 'gitlab':
        return `${web}/-/issues/${n}`;
      case 'azure':
        // https://dev.azure.com/org/projet/_git/depot → …/org/projet/_workitems/edit/n
        return `${web.replace(/\/_git\/.*$/, '')}/_workitems/edit/${n}`;
      default:
        return null;
    }
  }
  if (!mention.repo || mention.kind !== 'hash') return null;
  switch (hosted.provider) {
    case 'github':
    case 'bitbucket':
      return `https://${hosted.host}/${mention.repo}/issues/${n}`;
    case 'gitlab':
      return `https://${hosted.host}/${mention.repo}/-/issues/${n}`;
    default:
      return null;
  }
}
