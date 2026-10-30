import { Check, Ban, FileImage } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useT } from '../../i18n';
import { backend } from '../../lib/backend';
import { svgDataUrl } from '../../lib/svgIcon';
import { repoName } from '../../store/recent';
import { useRepoIcon, useRepoIcons } from '../../store/repoIcons';
import { TAB_GROUP_COLORS, type TabGroupColor } from '../../store/tabGroups';
import { useTabName, useTabs } from '../../store/tabs';
import { RepoIconGlyph } from '../RepoIcon';
import { REPO_ICONS } from '../repoIconCatalog';
import { Combobox } from '../Select';
import { Setting } from '../ui';

/** Couleur proposée pour une première icône. */
const DEFAULT_COLOR: TabGroupColor = 'blue';

/** Nom donné à une icône prise dans le dépôt (le catalogue n'a pas ce nom). */
const SVG_ICON = 'svg';

/**
 * Paramètres du dépôt › Apparence : nom de l'onglet, icône (catalogue ou SVG du dépôt) et
 * sa couleur. Propres à Gitsune (registre des dépôts), pas à Git : rien n'est écrit dans
 * `.git/config`.
 */
export function RepoAppearanceSection({ path }: { path: string }) {
  const t = useT();
  const icon = useRepoIcon(path);
  const name = useTabName(path);
  const alias = useTabs((s) => s.aliases[path] ?? '');
  const setIcon = useRepoIcons((s) => s.set);
  const color = icon?.color ?? DEFAULT_COLOR;
  const fromFile = !!icon?.file;
  // SVG du dépôt : fichiers suivis proposés, chemin saisi, erreur éventuelle.
  const [svgs, setSvgs] = useState<string[]>([]);
  const [file, setFile] = useState(icon?.file ?? '');
  const [fileError, setFileError] = useState<string | null>(null);

  // À l'ouverture : liste des SVG suivis, et copie de l'icône relue (fichier modifié depuis).
  // Astuce React : `ignore` évite d'écrire l'état d'une section déjà quittée.
  useEffect(() => {
    let ignore = false;
    void backend
      .trackedFilesWith(path, '.svg')
      .then((files) => !ignore && setSvgs(files))
      .catch(() => undefined);
    const current = useRepoIcons.getState().icons[path];
    if (current?.file) {
      void backend
        .readRepoFile(path, current.file)
        .then((svg) => {
          const data = svgDataUrl(svg);
          if (!ignore && data && data !== current.data) setIcon(path, { ...current, data });
        })
        .catch(() => undefined);
    }
    return () => {
      ignore = true;
    };
  }, [path, setIcon]);

  /** Prend le SVG `rel` du dépôt comme icône (copie gardée dans le registre). */
  const applyFile = async (rel: string) => {
    const target = rel.trim();
    if (!target) return;
    const svg = await backend.readRepoFile(path, target).catch(() => '');
    const data = svgDataUrl(svg);
    if (!data) {
      setFileError(t(svg ? 'identity.appearance.svgInvalid' : 'identity.appearance.svgMissing'));
      return;
    }
    setFileError(null);
    setIcon(path, { name: SVG_ICON, color, file: target, data });
  };

  return (
    <div className="settings-section">
      <h3>{t('identity.appearance.title')}</h3>
      <p className="section-desc">{t('identity.appearance.desc')}</p>

      <div className="repo-icon-preview" aria-hidden>
        <span className="repo-icon-preview-tab">
          {icon && <RepoIconGlyph icon={icon} size={15} />}
          <span>{name}</span>
        </span>
      </div>

      <Setting title={t('identity.appearance.name')} desc={t('identity.appearance.nameDesc')}>
        {/* Astuce React : `key` remonte le champ quand le nom change ailleurs (renommé depuis
            l'onglet) ; `defaultValue` évite un rendu à chaque frappe. */}
        <input
          key={alias}
          className="input"
          defaultValue={alias}
          placeholder={repoName(path)}
          onBlur={(e) => useTabs.getState().setAlias(path, e.target.value.trim() || null)}
          onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
        />
      </Setting>

      <div className="setting column">
        <div>
          <div>{t('identity.appearance.icon')}</div>
          <div className="desc">{t('identity.appearance.iconDesc')}</div>
        </div>
        <div
          className="repo-icon-grid"
          role="radiogroup"
          aria-label={t('identity.appearance.icon')}
        >
          <button
            type="button"
            role="radio"
            aria-checked={!icon}
            className={`repo-icon-choice${icon ? '' : ' selected'}`}
            title={t('identity.appearance.none')}
            onClick={() => setIcon(path, null)}
          >
            <Ban size={16} />
          </button>
          {Object.keys(REPO_ICONS).map((key) => (
            <button
              key={key}
              type="button"
              role="radio"
              aria-checked={!fromFile && icon?.name === key}
              aria-label={key}
              className={`repo-icon-choice${!fromFile && icon?.name === key ? ' selected' : ''}`}
              onClick={() => setIcon(path, { name: key, color })}
            >
              <RepoIconGlyph icon={{ name: key, color }} size={16} />
            </button>
          ))}
        </div>
      </div>

      <div className="setting column">
        <div>
          <div>{t('identity.appearance.svg')}</div>
          <div className={`desc${fileError ? ' error-text' : ''}`}>
            {fileError ?? t('identity.appearance.svgDesc')}
          </div>
        </div>
        <div className="repo-icon-file">
          {fromFile && icon && <RepoIconGlyph icon={icon} size={18} />}
          <Combobox
            value={file}
            onChange={setFile}
            suggestions={svgs}
            onPick={(value) => void applyFile(value)}
            onKeyDown={(e) => e.key === 'Enter' && void applyFile(file)}
            placeholder={svgs[0] ?? 'assets/logo.svg'}
            className={`input mono${fileError ? ' invalid' : ''}`}
            spellCheck={false}
          />
          <button
            type="button"
            className="btn"
            disabled={!file.trim()}
            onClick={() => void applyFile(file)}
          >
            <FileImage size={14} />
            {t('identity.appearance.svgUse')}
          </button>
        </div>
      </div>

      {/* Un SVG du dépôt garde ses propres couleurs : pas de choix de couleur. */}
      {!fromFile && (
        <Setting title={t('identity.appearance.color')}>
          <div
            className="group-colors"
            role="radiogroup"
            aria-label={t('identity.appearance.color')}
          >
            {TAB_GROUP_COLORS.map((c) => (
              <button
                key={c}
                type="button"
                role="radio"
                aria-checked={color === c}
                disabled={!icon}
                className={`group-color${color === c ? ' selected' : ''}`}
                style={{ '--swatch': `var(--tg-${c})` } as React.CSSProperties}
                title={t(`app.groups.colors.${c}`)}
                onClick={() => icon && setIcon(path, { ...icon, color: c })}
              >
                {color === c && <Check size={12} strokeWidth={3} />}
              </button>
            ))}
          </div>
        </Setting>
      )}
    </div>
  );
}
