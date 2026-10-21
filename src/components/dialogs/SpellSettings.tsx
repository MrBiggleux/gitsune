import { Check, Plus, X } from 'lucide-react';
import { useState } from 'react';
import { useT } from '../../i18n';
import { addToDictionary } from '../../lib/spell';
import { SPELL_LANGUAGES } from '../../lib/spell/languages';
import { useSettings } from '../../store/settings';
import { Setting, Switch } from '../ui';

/**
 * Réglages > Orthographe : activation, langues vérifiées (une ou plusieurs) et
 * dictionnaire personnel.
 */
export function SpellSettings() {
  const t = useT();
  const { spellCheck, spellLanguages, spellWords, set } = useSettings();
  const [word, setWord] = useState('');

  const add = () => {
    const w = word.trim();
    if (w) addToDictionary(w);
    setWord('');
  };

  return (
    <div className="settings-section">
      <h3>{t('spell.title')}</h3>
      <Setting title={t('spell.enabled')} desc={t('spell.enabledDesc')}>
        <Switch
          label={t('spell.enabled')}
          on={spellCheck}
          onChange={(v) => set({ spellCheck: v })}
        />
      </Setting>

      <h3>{t('spell.languages')}</h3>
      <p className="desc">{t('spell.languagesDesc')}</p>
      <div className={`spell-languages${spellCheck ? '' : ' off'}`}>
        {SPELL_LANGUAGES.map((l) => {
          const on = spellLanguages.includes(l.id);
          return (
            <button
              key={l.id}
              type="button"
              className={`spell-language${on ? ' active' : ''}`}
              aria-pressed={on}
              onClick={() =>
                set({
                  spellLanguages: on
                    ? spellLanguages.filter((x) => x !== l.id)
                    : [...spellLanguages, l.id],
                })
              }
            >
              <span className="spell-check">{on && <Check size={12} />}</span>
              <span className="grow">{l.name}</span>
              <span className="faint mono">{l.short}</span>
            </button>
          );
        })}
      </div>

      <h3>{t('spell.dictionary')}</h3>
      <p className="desc">{t('spell.dictionaryDesc')}</p>
      <form
        className="spell-add"
        onSubmit={(e) => {
          e.preventDefault();
          add();
        }}
      >
        <input
          className="input"
          value={word}
          placeholder={t('spell.addPlaceholder')}
          spellCheck={false}
          onChange={(e) => setWord(e.target.value)}
        />
        <button type="submit" className="btn" disabled={!word.trim()}>
          <Plus size={14} /> {t('spell.add')}
        </button>
      </form>
      {spellWords.length ? (
        <div className="spell-words">
          {spellWords.map((w) => (
            <span key={w} className="spell-word">
              {w}
              <button
                type="button"
                className="icon-btn small"
                title={t('spell.remove', { word: w })}
                onClick={() => set({ spellWords: spellWords.filter((x) => x !== w) })}
              >
                <X size={12} />
              </button>
            </span>
          ))}
        </div>
      ) : (
        <p className="desc faint">{t('spell.dictionaryEmpty')}</p>
      )}
    </div>
  );
}
