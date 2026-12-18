import { FolderGit2, Globe, PackageOpen } from 'lucide-react';
import { useT } from '../../i18n';
import { openDeployments } from '../../store/deployments';
import { useSources } from '../../store/sources';
import { useTabs } from '../../store/tabs';
import { useUi } from '../../store/ui';
import { Segmented } from '../ui';
import type { SkillPlace, SourceUse } from './SourcesSettings';

/** Clés des textes de chaque section (Réglages › Skills, Réglages › Hooks). */
const PREFIX = { skills: 'ai.skills', hooks: 'hooks' } as const;

/**
 * Onglets « Globaux » / « Spécifiques » des sections Skills et Hooks : déploiement chez
 * l'utilisateur (tous les dépôts) ou dans des dépôts choisis.
 */
export function PlaceTabs({
  use,
  value,
  onChange,
}: {
  use: SourceUse;
  value: SkillPlace;
  onChange: (place: SkillPlace) => void;
}) {
  const t = useT();
  const prefix = PREFIX[use];
  return (
    <div className="skills-places">
      <Segmented<SkillPlace>
        value={value}
        onChange={onChange}
        options={(['global', 'repo'] as const).map((place) => ({
          value: place,
          title: t(`${prefix}.placeIntro.${place}`),
          label: (
            <>
              {place === 'global' ? <Globe size={13} /> : <FolderGit2 size={13} />}
              {t(`${prefix}.places.${place}`)}
              <span className="faint">· {t(`${prefix}.places.${place}Hint`)}</span>
            </>
          ),
        }))}
      />
      <p className="faint">{t(`${prefix}.placeIntro.${value}`)}</p>
    </div>
  );
}

/** Onglet « Spécifiques » : où choisir les dépôts qui reçoivent les éléments des sources. */
export function RepoPlace({ use }: { use: SourceUse }) {
  const t = useT();
  const prefix = PREFIX[use];
  const installed = useSources((s) => !!s.info?.sources.some((x) => x.current));
  return (
    <div className="skills-repo-place">
      <button
        type="button"
        className="btn primary"
        disabled={!installed}
        onClick={() => {
          useUi.getState().close();
          useTabs.getState().activate(null);
          openDeployments();
        }}
      >
        <PackageOpen size={14} /> {t(`${prefix}.repoDeploy`)}
      </button>
      <div className="faint">
        <div>{t(`${prefix}.repoDeployHint`)}</div>
        <div>{t(`${prefix}.repoSingle`)}</div>
      </div>
    </div>
  );
}
