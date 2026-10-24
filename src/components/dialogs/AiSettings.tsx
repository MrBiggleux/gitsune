import { Check, CircleOff, ExternalLink, KeyRound, ShieldCheck, Trash2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import claudeLogo from '../../assets/providers/claude.svg';
import { useT } from '../../i18n';
import {
  CLAUDE_KEYS_URL,
  CLAUDE_MODELS,
  type AiProvider,
  type ClaudeModel,
} from '../../lib/assist';
import { backend } from '../../lib/backend';
import { openLink } from '../../lib/openLink';
import { useAssist } from '../../store/assist';
import { useSettings } from '../../store/settings';
import { notify } from '../../store/toasts';
import { Setting, Spinner } from '../ui';
import { Select } from '../Select';

/** Logo officiel d'un fournisseur d'IA (marque déposée, pour identifier le service). */
const AiMark = ({ logo }: { logo: string }) => (
  <span className="provider-mark" style={{ width: 14, height: 14 }}>
    <img src={logo} alt="" draggable={false} />
  </span>
);

/**
 * Réglages › IA : fournisseur, modèle et clé d'API. La clé part dans le trousseau du
 * système ; l'interface ne sait que si elle existe, jamais sa valeur.
 */
export function AiSettings() {
  const t = useT();
  const provider = useSettings((s) => s.aiProvider);
  const model = useSettings((s) => s.aiModel);
  const set = useSettings((s) => s.set);
  const status = useAssist((s) => s.status);
  const load = useAssist((s) => s.load);
  const [key, setKey] = useState('');
  const [busy, setBusy] = useState<'save' | 'verify' | 'remove' | null>(null);

  useEffect(() => {
    void load();
  }, [load]);

  const hasKey = !!status?.anthropicKey;
  const typed = key.trim();

  /** Astuce React : une seule fonction pour les trois boutons, `busy` dit lequel tourne. */
  const run = async (kind: 'save' | 'verify' | 'remove', action: () => Promise<string>) => {
    setBusy(kind);
    try {
      notify.success(await action());
    } catch (error) {
      notify.error(t(kind === 'verify' ? 'assist.checkFailed' : 'assist.saveFailed'), error);
    } finally {
      setBusy(null);
      void load();
    }
  };

  const save = () =>
    run('save', async () => {
      await backend.setAiKey(typed);
      setKey('');
      return t('assist.saved');
    });
  const verify = () =>
    run('verify', async () => {
      await backend.aiCheck(typed || null);
      return t('assist.verified');
    });
  const remove = () =>
    run('remove', async () => {
      await backend.setAiKey(null);
      return t('assist.removed');
    });

  return (
    <div className="settings-section ai-settings">
      <p className="section-desc">{t('assist.intro')}</p>
      <Setting title={t('assist.provider')} desc={t('assist.providerDesc')}>
        {/* Liste déroulante : d'autres fournisseurs viendront s'y ajouter (Copilot…). */}
        <Select<AiProvider>
          className="settings-select ai-select"
          value={provider}
          onChange={(aiProvider) => set({ aiProvider })}
          aria-label={t('assist.provider')}
          options={[
            { value: 'off', label: t('assist.off'), icon: <CircleOff size={14} /> },
            '-',
            {
              value: 'anthropic',
              label: t('assist.anthropic'),
              icon: <AiMark logo={claudeLogo} />,
            },
          ]}
        />
      </Setting>
      {provider === 'anthropic' && (
        <>
          <Setting
            title={t('assist.model')}
            desc={`${t(`assist.modelHints.${model as ClaudeModel}`)}. ${t('assist.modelDesc')}`}
          >
            <Select
              className="settings-select ai-select"
              aria-label={t('assist.model')}
              value={model}
              onChange={(aiModel) => set({ aiModel })}
              options={CLAUDE_MODELS.map((m) => ({
                value: m.id,
                label: m.name,
                hint: m.price,
              }))}
            />
          </Setting>
          <div className="setting column">
            <div>
              <div>{t('assist.key')}</div>
              <div className="desc">
                {hasKey ? (
                  <span className="badge ok">
                    <Check size={11} /> {t('assist.keySaved')}
                  </span>
                ) : (
                  t('assist.keyDesc')
                )}
              </div>
            </div>
            <form
              className="input-row"
              onSubmit={(e) => {
                e.preventDefault();
                if (typed) void save();
              }}
            >
              <div className="input-icon grow">
                <KeyRound size={14} />
                <input
                  className="input mono"
                  type="password"
                  autoComplete="off"
                  spellCheck={false}
                  value={key}
                  placeholder={t('assist.keyPlaceholder')}
                  aria-label={t('assist.key')}
                  onChange={(e) => setKey(e.target.value)}
                />
              </div>
              <button type="submit" className="btn primary" disabled={!typed || !!busy}>
                {busy === 'save' ? <Spinner /> : <Check size={14} />} {t('assist.save')}
              </button>
              <button
                type="button"
                className="btn"
                disabled={(!typed && !hasKey) || !!busy}
                onClick={() => void verify()}
              >
                {busy === 'verify' ? <Spinner /> : <ShieldCheck size={14} />} {t('assist.verify')}
              </button>
            </form>
            <div className="ai-key-actions">
              <button
                type="button"
                className="btn ghost"
                onClick={() => void openLink(CLAUDE_KEYS_URL)}
              >
                <ExternalLink size={14} /> {t('assist.createKey')}
              </button>
              {hasKey && (
                <button
                  type="button"
                  className="btn ghost danger-text"
                  disabled={!!busy}
                  onClick={() => void remove()}
                >
                  {busy === 'remove' ? <Spinner /> : <Trash2 size={14} />} {t('assist.remove')}
                </button>
              )}
            </div>
          </div>
        </>
      )}
    </div>
  );
}
