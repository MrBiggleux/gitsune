import { useMemo } from 'react';
import { LANGUAGES, useT, type Language } from '../../i18n';
import { useSettings } from '../../store/settings';
import { Select } from '../Select';

/**
 * Choix de la langue, avec le drapeau de chaque langue en SVG (les drapeaux emoji ne
 * s'affichent pas sous Windows) : la liste déroulante thémée de l'application, les
 * drapeaux en icônes.
 */
export function LanguageSelect() {
  const t = useT();
  const language = useSettings((s) => s.language);
  // Astuce React : options construites une seule fois (la liste des langues est fixe).
  const options = useMemo(
    () =>
      LANGUAGES.map(({ code, name, flag: Flag }) => ({
        value: code,
        label: name,
        icon: <Flag className="flag" aria-hidden />,
      })),
    [],
  );
  return (
    <Select<Language>
      className="lang-select"
      aria-label={t('dialogs.settings.language')}
      value={language}
      onChange={(code) => useSettings.getState().set({ language: code })}
      options={options}
    />
  );
}
