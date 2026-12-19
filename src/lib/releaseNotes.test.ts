import { describe, expect, it } from 'vitest';
import changelog from '../../CHANGELOG.md?raw';
import {
  cleanItem,
  compareVersions,
  parseChangelog,
  RELEASES,
  releasesIn,
  releasesSince,
  TRANSLATED_RELEASES,
  startupNotice,
  type StartupState,
} from './releaseNotes';

// Forme écrite par release-please (voir release-please-config.json : sections avec emoji).
const sample = `# Changelog

## [0.3.0](https://github.com/MrBiggleux/gitsune/compare/v0.2.0...v0.3.0) (2026-11-02)


### ✨ New features

* built-in help ([#33](https://github.com/MrBiggleux/gitsune/issues/33)) ([abc1234](https://github.com/MrBiggleux/gitsune/commit/abc1234))
* **tabs:** collapsible groups ([def5678](https://github.com/MrBiggleux/gitsune/commit/def5678))

### 🐛 Fixes

* up-to-date pull badge ([0123abc](https://github.com/MrBiggleux/gitsune/commit/0123abc))

## [0.2.0](https://github.com/MrBiggleux/gitsune/compare/v0.1.0...v0.2.0) (2026-10-23)

### ✨ New features

* first published version
`;

describe('notes de version', () => {
  it('découpe le changelog par version et par section, sans les liens', () => {
    const releases = parseChangelog(sample);
    expect(releases.map((r) => [r.version, r.date])).toEqual([
      ['0.3.0', '2026-11-02'],
      ['0.2.0', '2026-10-23'],
    ]);
    expect(releases[0].sections).toEqual([
      { title: '✨ New features', items: ['built-in help', 'tabs: collapsible groups'] },
      { title: '🐛 Fixes', items: ['up-to-date pull badge'] },
    ]);
    expect(cleanItem('voir [la doc](https://x) ([#1](https://y))')).toBe('voir la doc');
    // Changelog sans version (en-tête seul, avant la première publication) : aucune note.
    expect(parseChangelog('# Changelog\n\n')).toEqual([]);
  });

  it('lit le CHANGELOG.md du dépôt', () => {
    // Tenu par release-please : il peut n'avoir encore que son en-tête.
    for (const release of parseChangelog(changelog)) {
      expect(release.version).toMatch(/^\d+\.\d+\.\d+/);
      for (const item of release.sections.flatMap((s) => s.items))
        expect(item).not.toMatch(/\]\(|https?:/);
    }
  });

  it('traductions fidèles au changelog : mêmes sections, autant d’éléments', () => {
    const emoji = (title: string) => [...title][0];
    const latest = RELEASES[0]?.version ?? '0.0.0';
    for (const [language, list] of Object.entries(TRANSLATED_RELEASES)) {
      for (const release of list) {
        const original = RELEASES.find((r) => r.version === release.version);
        if (!original) {
          // Traduite d'avance : seulement une version à venir.
          expect(
            compareVersions(release.version, latest),
            `${language} ${release.version}`,
          ).toBeGreaterThan(0);
          continue;
        }
        const shape = (r: typeof release) =>
          r.sections.map((s) => [emoji(s.title), s.items.length]);
        expect(shape(release), `${language} ${release.version}`).toEqual(shape(original));
      }
    }
  });

  it('montre la traduction, sinon l’original', () => {
    const original = parseChangelog(sample);
    const fr = parseChangelog(
      '## 0.3.0\n\n### ✨ Nouveautés\n\n* aide intégrée\n* **onglets:** groupes',
      ' : ',
    );
    const shown = releasesIn('fr', original, { fr });
    expect(shown[0]).toMatchObject({ version: '0.3.0', date: '2026-11-02' });
    expect(shown[0].sections[0].items).toEqual(['aide intégrée', 'onglets : groupes']);
    expect(shown[1]).toMatchObject({ version: '0.2.0', untranslated: true });
    expect(releasesIn('en', original, { fr })).toBe(original);
  });

  it('compare les versions', () => {
    expect(compareVersions('0.10.0', '0.9.1')).toBeGreaterThan(0);
    // Préversions (SemVer) : avant la version finale, et dans l'ordre de leur numéro.
    expect(compareVersions('1.2.3', '1.2.3-beta.1')).toBeGreaterThan(0);
    expect(compareVersions('0.5.0-beta.2', '0.5.0-beta.1')).toBeGreaterThan(0);
    expect(compareVersions('0.5.0-beta.10', '0.5.0-beta.9')).toBeGreaterThan(0);
    expect(compareVersions('0.5.0-rc.1', '0.5.0-beta.3')).toBeGreaterThan(0);
    expect(compareVersions('0.5.0-beta', '0.5.0-beta.1')).toBeLessThan(0);
    expect(compareVersions('0.5.0-beta.1', '0.4.0')).toBeGreaterThan(0);
    expect(compareVersions('v1.2.3+7', '1.2.3')).toBe(0);
    const releases = parseChangelog(sample);
    expect(releasesSince(releases, '0.2.0', '0.3.0').map((r) => r.version)).toEqual(['0.3.0']);
    expect(releasesSince(releases, null, '0.3.0')).toHaveLength(2);
    expect(releasesSince(releases, '0.3.0', '0.3.0')).toEqual([]);
    // Passage d'une préversion à la version finale : ses notes sont montrées.
    expect(releasesSince(releases, '0.3.0-beta.1', '0.3.0').map((r) => r.version)).toEqual([
      '0.3.0',
    ]);
  });

  it('choisit quoi montrer au démarrage', () => {
    const at = (state: Partial<StartupState>) =>
      startupNotice({
        seen: '0.2.0',
        current: '0.3.0',
        knownUser: true,
        enabled: true,
        hasNotes: true,
        ...state,
      });
    // Mise à jour : les nouveautés.
    expect(at({})).toBe('releases');
    // Nouvelle installation : rien ; installation d'avant les notes : les nouveautés.
    expect(at({ seen: null, knownUser: false })).toBeNull();
    expect(at({ seen: null, knownUser: true })).toBe('releases');
    // Même version, ou retour à une version plus ancienne : rien.
    expect(at({ seen: '0.3.0' })).toBeNull();
    expect(at({ seen: '0.4.0' })).toBeNull();
    // « Fermer et ne plus montrer » : plus rien, même après une mise à jour.
    expect(at({ enabled: false })).toBeNull();
    expect(at({ seen: null, enabled: false })).toBeNull();
    // Changelog sans notes pour cette version : rien à montrer.
    expect(at({ hasNotes: false })).toBeNull();
  });
});
