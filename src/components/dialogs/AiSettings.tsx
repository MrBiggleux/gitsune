import {
  Check,
  Download,
  ExternalLink,
  KeyRound,
  LogIn,
  RefreshCw,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { useT } from '../../i18n';
import {
  COPILOT_AUTO,
  COPILOT_INSTALL_URL,
  DEFAULT_MODELS,
  KEYED_SERVICES,
  type AiKeyedService,
  type AiProvider,
} from '../../lib/assist';
import { backend } from '../../lib/backend';
import { openLink } from '../../lib/openLink';
import { hasKey, useAssist } from '../../store/assist';
import { useSettings } from '../../store/settings';
import { notify } from '../../store/toasts';
import { AiProviderMark } from '../AiProviderMark';
import { Combobox, Select } from '../Select';
import { Setting, Spinner, Switch } from '../ui';

/**
 * Réglages › IA : fournisseur, modèle, et sa clé d'API (dans le trousseau du système :
 * l'interface ne sait que si elle existe) ou, pour Copilot, sa CLI et sa connexion.
 */
export function AiSettings() {
  const t = useT();
  const enabled = useSettings((s) => s.aiEnabled);
  const provider = useSettings((s) => s.aiProvider);
  const set = useSettings((s) => s.set);

  return (
    <div className="settings-section ai-settings">
      <p className="section-desc">{t('assist.intro')}</p>
      <Setting title={t('assist.enabled')} desc={t('assist.enabledDesc')}>
        <Switch
          label={t('assist.enabled')}
          on={enabled}
          onChange={(aiEnabled) => set({ aiEnabled })}
        />
      </Setting>
      {enabled && (
        <>
          <Setting title={t('assist.provider')} desc={t('assist.providerDesc')}>
            {/* Liste déroulante : la place ne manque pas pour d'autres fournisseurs. */}
            <Select<AiProvider>
              className="settings-select ai-select"
              value={provider}
              onChange={(aiProvider) => set({ aiProvider })}
              aria-label={t('assist.provider')}
              options={(['anthropic', 'openai', 'gemini', 'copilot'] as const).map((p) => ({
                value: p,
                label: t(`assist.providers.${p}`),
                icon: <AiProviderMark provider={p} />,
              }))}
            />
          </Setting>
          {provider === 'copilot' ? (
            <CopilotSettings />
          ) : (
            <KeyedSettings key={provider} provider={provider} />
          )}
        </>
      )}
    </div>
  );
}

/** Fournisseur à clé d'API : modèle et clé. */
function KeyedSettings({ provider }: { provider: AiKeyedService }) {
  const t = useT();
  const service = KEYED_SERVICES[provider];
  const model = useSettings((s) => s.aiModels[provider] ?? DEFAULT_MODELS[provider]);
  const set = useSettings((s) => s.set);
  const status = useAssist((s) => s.status);
  const load = useAssist((s) => s.load);
  const [key, setKey] = useState('');
  const [busy, setBusy] = useState<'save' | 'verify' | 'remove' | null>(null);

  useEffect(() => {
    void load();
  }, [load]);

  const saved = hasKey(status, provider);
  const typed = key.trim();
  const tier = service.models.find((m) => m.id === model)?.tier;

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
      await backend.setAiKey(provider, typed);
      setKey('');
      return t('assist.saved');
    });
  const verify = () =>
    run('verify', async () => {
      await backend.aiCheck(provider, typed || null);
      return t('assist.verified');
    });
  const remove = () =>
    run('remove', async () => {
      await backend.setAiKey(provider, null);
      return t('assist.removed');
    });

  return (
    <>
      <Setting
        title={t('assist.model')}
        desc={`${tier ? `${t(`assist.modelHints.${tier}`)}. ` : ''}${t('assist.modelDesc')}`}
      >
        <Select
          className="settings-select ai-select"
          value={model}
          onChange={(id) =>
            set({ aiModels: { ...useSettings.getState().aiModels, [provider]: id } })
          }
          aria-label={t('assist.model')}
          options={service.models.map((m) => ({ value: m.id, label: m.name, hint: m.price }))}
        />
      </Setting>
      <div className="setting column">
        <div>
          <div>{t('assist.key')}</div>
          <div className="desc">
            {saved ? (
              <span className="badge ok">
                <Check size={11} /> {t('assist.keySaved')}
              </span>
            ) : (
              t('assist.keyDesc')
            )}
          </div>
          {provider !== 'anthropic' && (
            <div className="desc faint">{t(`assist.keyNotes.${provider}`)}</div>
          )}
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
              placeholder={service.keyPlaceholder}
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
            disabled={(!typed && !saved) || !!busy}
            onClick={() => void verify()}
          >
            {busy === 'verify' ? <Spinner /> : <ShieldCheck size={14} />} {t('assist.verify')}
          </button>
        </form>
        <div className="ai-key-actions">
          <button
            type="button"
            className="btn ghost"
            onClick={() => void openLink(service.keysUrl)}
          >
            <ExternalLink size={14} /> {t('assist.createKey')}
          </button>
          {saved && (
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
  );
}

/** GitHub Copilot : la CLI (installée ?), sa connexion au compte GitHub et le modèle. */
function CopilotSettings() {
  const t = useT();
  const copilot = useAssist((s) => s.copilot);
  const loadCopilot = useAssist((s) => s.loadCopilot);
  const model = useSettings((s) => s.aiModels.copilot ?? DEFAULT_MODELS.copilot);
  const set = useSettings((s) => s.set);
  const [detecting, setDetecting] = useState(false);
  const [logging, setLogging] = useState(false);

  const detect = async () => {
    setDetecting(true);
    await loadCopilot();
    setDetecting(false);
  };
  // Recherche de la CLI à l'ouverture de la section (installée entre-temps ?).
  useEffect(() => {
    void loadCopilot();
  }, [loadCopilot]);

  const login = async () => {
    setLogging(true);
    try {
      await backend.copilotLogin();
      notify.success(t('assist.copilot.loggedIn'));
    } catch (error) {
      notify.error(t('assist.copilot.loginFailed'), error);
    } finally {
      setLogging(false);
    }
  };

  const installed = !!copilot?.installed;
  return (
    <>
      <Setting
        title={t('assist.copilot.cli')}
        desc={
          !copilot
            ? t('assist.copilot.detecting')
            : installed
              ? t('assist.copilot.installed', { version: copilot.version ?? '' })
              : t('assist.copilot.missing')
        }
      >
        <div className="row-gap">
          {copilot && !installed && (
            <button
              type="button"
              className="btn"
              onClick={() => void openLink(COPILOT_INSTALL_URL)}
            >
              <Download size={14} /> {t('assist.copilot.install')}
            </button>
          )}
          <button
            type="button"
            className="btn ghost"
            disabled={detecting}
            onClick={() => void detect()}
          >
            {detecting ? <Spinner /> : <RefreshCw size={14} />} {t('assist.copilot.detect')}
          </button>
        </div>
      </Setting>
      <Setting title={t('assist.copilot.login')} desc={t('assist.copilot.loginDesc')}>
        <button
          type="button"
          className="btn"
          disabled={!installed || logging}
          onClick={() => void login()}
        >
          {logging ? <Spinner /> : <LogIn size={14} />}{' '}
          {logging ? t('assist.copilot.loggingIn') : t('assist.copilot.loginButton')}
        </button>
      </Setting>
      <Setting title={t('assist.model')} desc={t('assist.copilot.modelDesc')}>
        <Combobox
          className="input mono"
          style={{ width: 240 }}
          value={model}
          suggestions={[COPILOT_AUTO]}
          placeholder={COPILOT_AUTO}
          spellCheck={false}
          aria-label={t('assist.model')}
          onChange={(value) =>
            set({ aiModels: { ...useSettings.getState().aiModels, copilot: value.trim() } })
          }
        />
      </Setting>
      <p className="desc faint ai-copilot-note">{t('assist.copilot.note')}</p>
    </>
  );
}
