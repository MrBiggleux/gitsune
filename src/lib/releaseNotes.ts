// Notes de version : le CHANGELOG.md tenu par release-please (en anglais), lu au build
// (`?raw`) et découpé par version, et ses traductions (`help/changelog/<langue>.md`, mêmes
// versions et mêmes éléments). Fonctions pures, testées à part (`releaseNotes.test.ts`).
import changelog from '../../CHANGELOG.md?raw';
import changelogFr from '../help/changelog/fr.md?raw';
import changelogSr from '../help/changelog/sr.md?raw';

export interface ReleaseSection {
  /** Titre de la section (« ✨ Nouveautés », « 🐛 Corrections »…). */
  title: string;
  items: string[];
}

export interface Release {
  version: string;
  /** Date de publication (AAAA-MM-JJ), si indiquée. */
  date: string | null;
  sections: ReleaseSection[];
  /** Texte d'origine (anglais) faute de traduction de cette version. */
  untranslated?: boolean;
}

/** Version de l'application (package.json), posée par Vite au build (vite.config.ts). */
export const APP_VERSION: string = typeof __APP_VERSION__ === 'string' ? __APP_VERSION__ : '0.0.0';

/**
 * Versions du changelog, de la plus récente à la plus ancienne. Les liens de release-please
 * (commits, issues, comparaison) sont retirés : il reste le texte des éléments.
 */
export function parseChangelog(markdown: string, scopeSeparator = ': '): Release[] {
  const releases: Release[] = [];
  let section: ReleaseSection | null = null;
  for (const line of markdown.split(/\r?\n/)) {
    const version =
      /^##\s+\[?v?(\d+\.\d+\.\d+[^\]\s]*)\]?(?:\([^)]*\))?\s*(?:\((\d{4}-\d{2}-\d{2})\))?/.exec(
        line,
      );
    if (version) {
      releases.push({ version: version[1], date: version[2] ?? null, sections: [] });
      section = null;
      continue;
    }
    const release = releases[releases.length - 1];
    if (!release) continue;
    const heading = /^###\s+(.+?)\s*$/.exec(line);
    if (heading) {
      section = { title: heading[1], items: [] };
      release.sections.push(section);
      continue;
    }
    const item = /^\s*[*-]\s+(.+?)\s*$/.exec(line);
    if (item && section) section.items.push(cleanItem(item[1], scopeSeparator));
  }
  return releases.filter((r) => r.sections.some((s) => s.items.length > 0));
}

/** Texte d'un élément sans ses références : `([#22](…))`, `([61d4a4a](…))`, `**portée:**`. */
export function cleanItem(text: string, scopeSeparator = ': '): string {
  return text
    .replace(/\s*\(\[[^\]]*\]\([^)]*\)\)/g, '')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/^\*\*([^*]+):\*\*\s*/, `$1${scopeSeparator}`)
    .trim();
}

/**
 * Comparaison de versions selon SemVer : `x.y.z`, puis une préversion (`0.5.0-beta.1`)
 * passe avant la version finale et les préversions se suivent (`beta.1` < `beta.2` <
 * `beta.10`). Les métadonnées de build (`+…`) sont ignorées.
 */
export function compareVersions(a: string, b: string): number {
  const split = (v: string) => {
    const [core, ...pre] = v.replace(/^v/, '').split('+')[0].split('-');
    const numbers = core.split('.').map((n) => Number.parseInt(n, 10) || 0);
    return { numbers, pre: pre.join('-').split('.').filter(Boolean) };
  };
  const [x, y] = [split(a), split(b)];
  for (let i = 0; i < 3; i++) {
    const delta = (x.numbers[i] ?? 0) - (y.numbers[i] ?? 0);
    if (delta) return delta;
  }
  // Sans préversion : version finale, après toutes ses préversions.
  if (!x.pre.length || !y.pre.length) return y.pre.length - x.pre.length;
  for (let i = 0; i < Math.min(x.pre.length, y.pre.length); i++) {
    const [p, q] = [x.pre[i], y.pre[i]];
    const [m, n] = [/^\d+$/.test(p), /^\d+$/.test(q)];
    if (m && n && Number(p) !== Number(q)) return Number(p) - Number(q);
    // Un identifiant numérique passe avant un identifiant alphanumérique.
    if (m !== n) return m ? -1 : 1;
    if (!m && p !== q) return p < q ? -1 : 1;
  }
  return x.pre.length - y.pre.length;
}

/** Versions publiées après `seen` (exclue) et jusqu'à `current` (incluse). */
export const releasesSince = (releases: Release[], seen: string | null, current: string) =>
  releases.filter(
    (r) =>
      compareVersions(r.version, current) <= 0 &&
      (seen === null || compareVersions(r.version, seen) > 0),
  );

/** Ce que le démarrage doit savoir pour décider d'afficher les nouveautés. */
export interface StartupState {
  /** Dernière version dont les nouveautés ont été vues (`null` : jamais). */
  seen: string | null;
  /** Version installée. */
  current: string;
  /** Des réglages existent déjà : installation d'avant les notes de version. */
  knownUser: boolean;
  /** Réglage « Afficher les nouveautés après une mise à jour » (faux : « Ne plus montrer »). */
  enabled: boolean;
  /** Le changelog a des notes entre `seen` et `current` (vide : rien à montrer). */
  hasNotes: boolean;
}

/**
 * Au démarrage : les notes de version après une mise à jour, sinon rien. Nouvelle
 * installation : rien (la version est seulement notée). Retour à une version plus
 * ancienne, nouveautés désactivées ou changelog sans notes pour cette version : rien.
 */
export function startupNotice({
  seen,
  current,
  knownUser,
  enabled,
  hasNotes,
}: StartupState): 'releases' | null {
  if (!enabled || !hasNotes) return null;
  if (seen === null) return knownUser ? 'releases' : null;
  return compareVersions(current, seen) > 0 ? 'releases' : null;
}

/** Notes de version de l'application (CHANGELOG.md, lu au build). */
export const RELEASES = parseChangelog(changelog);

/** Traductions du changelog (l'anglais est l'original ; espace avant « : » en français). */
export const TRANSLATED_RELEASES: Record<string, Release[]> = {
  fr: parseChangelog(changelogFr, ' : '),
  sr: parseChangelog(changelogSr),
};

/**
 * Notes dans une langue : chaque version de l'original, traduite si sa traduction existe,
 * sinon en anglais (`untranslated`). Les versions traduites d'avance (pas encore publiées)
 * attendent l'original.
 */
export function releasesIn(
  language: string,
  original: Release[] = RELEASES,
  translated: Record<string, Release[]> = TRANSLATED_RELEASES,
): Release[] {
  const list = translated[language];
  if (!list) return original;
  return original.map((release) => {
    const found = list.find((r) => r.version === release.version);
    return found ? { ...found, date: release.date } : { ...release, untranslated: true };
  });
}
