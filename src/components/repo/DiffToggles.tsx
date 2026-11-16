import { Highlighter, Pilcrow, Space, WrapText } from 'lucide-react';
import { useT } from '../../i18n';
import { useSettings } from '../../store/settings';
import { Toggle } from './CodeParts';

/**
 * Options communes à toutes les vues qui montrent du code comparé (diff d'un fichier,
 * comparaison de révisions, revue de PR, résolution des conflits) : espaces ignorés,
 * symboles invisibles, retour à la ligne et coloration syntaxique. Un seul réglage par
 * option, partagé par les vues (store `settings`) : l'activer dans l'une l'active partout.
 *
 * Astuce React : un sélecteur zustand par réglage, pour que la barre ne se redessine pas
 * quand un autre réglage (thème, langue…) change.
 */
export function DiffToggles({
  wrap = true,
  syntax = true,
}: {
  /** Retour à la ligne des longues lignes (vues qui le gèrent par la classe `wrap`). */
  wrap?: boolean;
  /** Coloration syntaxique (vues qui colorent) ; `'icon'` : sans libellé (barre étroite). */
  syntax?: boolean | 'icon';
}) {
  const t = useT();
  const ignoreWhitespace = useSettings((s) => s.ignoreWhitespace);
  const showWhitespace = useSettings((s) => s.showWhitespace);
  const diffWrap = useSettings((s) => s.diffWrap);
  const syntaxHighlight = useSettings((s) => s.syntaxHighlight);
  const set = useSettings((s) => s.set);
  return (
    <>
      <Toggle
        on={ignoreWhitespace}
        onChange={(v) => set({ ignoreWhitespace: v })}
        icon={<Space size={14} />}
        label={t('repo.diff.ignoreWhitespace')}
        tip={t('repo.diff.ignoreWhitespaceHint')}
        iconOnly
      />
      <Toggle
        on={showWhitespace}
        onChange={(v) => set({ showWhitespace: v })}
        icon={<Pilcrow size={14} />}
        label={t('repo.diff.showWhitespace')}
        tip={t('repo.diff.showWhitespaceHint')}
        iconOnly
      />
      {wrap && (
        <Toggle
          on={diffWrap}
          onChange={(v) => set({ diffWrap: v })}
          icon={<WrapText size={14} />}
          label={t('repo.diff.wrap')}
          tip={t('repo.diff.wrapHint')}
          iconOnly
        />
      )}
      {syntax && (
        <Toggle
          on={syntaxHighlight}
          onChange={(v) => set({ syntaxHighlight: v })}
          icon={<Highlighter size={14} />}
          label={t('repo.diff.syntax')}
          iconOnly={syntax === 'icon'}
        />
      )}
    </>
  );
}
