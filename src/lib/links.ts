/**
 * Liens dans les textes (messages de commit, titres de PR) : adresses web, et références
 * de tickets transformées en liens (« #123 », « AB#45 », « PROJ-678 »…) d'après des règles :
 * automatiques selon l'hébergeur du dépôt, ou ajoutées dans les réglages (Jira, Linear…).
 */
import type { HostedRepo } from './types';

/** Règle de suivi de tickets : motif (expression régulière) et modèle d'URL ($1, $2…). */
export interface IssueTracker {
  id: string;
  name: string;
  pattern: string;
  url: string;
  enabled: boolean;
  /** Dépôts concernés : chemin ou URL de remote contenant ce texte (vide : tous). */
  scope: string;
}

export interface LinkRule {
  regex: RegExp;
  url: string;
}

export type Segment = { text: string; href?: undefined } | { text: string; href: string };

const URL_RE = /\bhttps?:\/\/[^\s<>"'`]+[^\s<>"'`.,;:!?)\]}]/g;

/** Règles automatiques d'après l'hébergeur du remote (GitHub, GitLab, Azure DevOps…). */
export function hostedRules(hosted: HostedRepo | null): LinkRule[] {
  if (!hosted) return [];
  const web = hosted.webUrl.replace(/\/$/, '');
  switch (hosted.provider) {
    case 'github':
      return [
        // owner/repo#12 : ticket d'un autre dépôt.
        { regex: /\b([\w.-]+\/[\w.-]+)#(\d+)\b/g, url: `https://${hosted.host}/$1/issues/$2` },
        { regex: /(?<![\w/&])(?:#|GH-)(\d+)\b/g, url: `${web}/issues/$1` },
      ];
    case 'gitlab':
      return [
        { regex: /(?<![\w/&])#(\d+)\b/g, url: `${web}/-/issues/$1` },
        { regex: /(?<![\w/&])!(\d+)\b/g, url: `${web}/-/merge_requests/$1` },
      ];
    case 'azure': {
      const project = hosted.project ?? hosted.name;
      const org = `https://${hosted.host === 'dev.azure.com' ? 'dev.azure.com' : hosted.host}/${hosted.owner}`;
      return [
        { regex: /\bAB#(\d+)\b/g, url: `${org}/${encodeURIComponent(project)}/_workitems/edit/$1` },
        { regex: /(?<![\w/&])!(\d+)\b/g, url: `${web}/pullrequest/$1` },
      ];
    }
    case 'bitbucket':
      return [{ regex: /(?<![\w/&])#(\d+)\b/g, url: `${web}/issues/$1` }];
    default:
      return [];
  }
}

/** Expression régulière d'une règle saisie dans les réglages (`null` : invalide). */
export function compileTracker(tracker: Pick<IssueTracker, 'pattern'>): RegExp | null {
  if (!tracker.pattern.trim()) return null;
  try {
    return new RegExp(tracker.pattern, 'g');
  } catch {
    return null;
  }
}

/** Règles personnalisées actives pour un dépôt (chemin, URL des remotes). */
export function trackerRules(trackers: IssueTracker[], context: string[]): LinkRule[] {
  return trackers.flatMap((tracker) => {
    if (!tracker.enabled || !tracker.url.trim()) return [];
    const scope = tracker.scope.trim().toLowerCase();
    if (scope && !context.some((c) => c.toLowerCase().includes(scope))) return [];
    const regex = compileTracker(tracker);
    return regex ? [{ regex, url: tracker.url }] : [];
  });
}

/** URL d'une correspondance : $0 (tout), $1… (groupes), {0} et {1} acceptés aussi. */
const fill = (template: string, match: RegExpExecArray) =>
  template.replace(/\$(\d)|\{(\d)\}/g, (_, a: string, b: string) =>
    encodeURI(match[Number(a ?? b)] ?? ''),
  );

/**
 * Découpe un texte en morceaux simples et en liens (adresses web d'abord, puis règles
 * dans l'ordre : en cas de chevauchement, la première correspondance l'emporte).
 */
export function linkify(text: string, rules: LinkRule[]): Segment[] {
  const found: { start: number; end: number; href: string }[] = [];
  const take = (start: number, end: number, href: string) => {
    if (found.some((f) => start < f.end && end > f.start)) return;
    found.push({ start, end, href });
  };
  for (const match of text.matchAll(URL_RE))
    take(match.index, match.index + match[0].length, match[0]);
  for (const rule of rules) {
    const regex = new RegExp(
      rule.regex.source,
      rule.regex.flags.includes('g') ? rule.regex.flags : `${rule.regex.flags}g`,
    );
    for (let match = regex.exec(text); match; match = regex.exec(text)) {
      if (match[0] === '') {
        regex.lastIndex++;
        continue;
      }
      take(match.index, match.index + match[0].length, fill(rule.url, match));
    }
  }
  found.sort((a, b) => a.start - b.start);
  const out: Segment[] = [];
  let at = 0;
  for (const f of found) {
    if (f.start > at) out.push({ text: text.slice(at, f.start) });
    out.push({ text: text.slice(f.start, f.end), href: f.href });
    at = f.end;
  }
  if (at < text.length) out.push({ text: text.slice(at) });
  return out;
}

/** Règles prêtes à l'emploi, proposées dans les réglages. */
export const TRACKER_PRESETS: Omit<IssueTracker, 'id' | 'enabled' | 'scope'>[] = [
  {
    name: 'Jira',
    pattern: '\\b([A-Z][A-Z0-9]+-\\d+)\\b',
    url: 'https://votre-site.atlassian.net/browse/$1',
  },
  {
    name: 'Linear',
    pattern: '\\b([A-Z]{2,}-\\d+)\\b',
    url: 'https://linear.app/votre-equipe/issue/$1',
  },
  {
    name: 'YouTrack',
    pattern: '\\b([A-Z][A-Z0-9]+-\\d+)\\b',
    url: 'https://votre-site.youtrack.cloud/issue/$1',
  },
  {
    name: 'Redmine',
    pattern: '(?<![\\w/&])#(\\d+)\\b',
    url: 'https://redmine.exemple.fr/issues/$1',
  },
  {
    name: 'Azure Boards',
    pattern: '\\bAB#(\\d+)\\b',
    url: 'https://dev.azure.com/organisation/projet/_workitems/edit/$1',
  },
];
