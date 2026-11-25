import {
  CircleCheck,
  Check,
  CircleAlert,
  Copy,
  Download,
  ExternalLink,
  KeyRound,
  Link2,
  LogIn,
  PlugZap,
  RefreshCw,
  ShieldCheck,
  Trash2,
  ShieldAlert,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useLocale, useT } from '../../i18n';
import {
  AI_PROVIDERS,
  COMPATIBLE_EXAMPLES,
  COPILOT_AUTO,
  COPILOT_INSTALL_URL,
  DEFAULT_MODELS,
  formatPrice,
  knownModels,
  LOCAL_SERVERS,
  localServerOf,
  providerInfo,
  type AiKeyedService,
  type AiProvider,
} from '../../lib/assist';
import { backend } from '../../lib/backend';
import type { CopilotDeviceCode } from '../../lib/types';
import { openLink } from '../../lib/openLink';
import { hasKey, useAssist } from '../../store/assist';
import { useSettings } from '../../store/settings';
import { useAiPolicy } from '../../store/aiPolicy';
import { errorText, notify } from '../../store/toasts';
import { AiProviderMark } from '../AiProviderMark';
import { Combobox, Select } from '../Select';
import { McpSettings } from './McpSettings';
import { Setting, Spinner, Switch } from '../ui';

/**
 * Réglages › IA : fournisseur, modèle, et sa clé d'API (dans le trousseau du système :
 * l'interface ne sait que si elle existe), pour Copilot sa CLI et sa connexion, pour un
 * modèle local l'adresse de son serveur, pour un point d'accès compatible OpenAI son adresse
 * et sa clé.
 */
export function AiSettings() {
  const t = useT();
  const enabled = useSettings((s) => s.aiEnabled);
  const provider = useSettings((s) => s.aiProvider);
  const set = useSettings((s) => s.set);
  const policy = useAiPolicy();

  return (
    <div className="settings-section ai-settings">
      <p className="section-desc">{t('assist.intro')}</p>
      {/* Règle du poste (GITSUNE_AI) : posée par l'administrateur, pas modifiable ici. */}
      {(policy.disabled || policy.localOnly) && (
        <p className="policy-notice">
          <ShieldAlert size={15} />
          {t(policy.disabled ? 'assist.policyOff' : 'assist.policyLocal', {
            variable: policy.variable,
          })}
        </p>
      )}
      {!policy.disabled && (
        <Setting title={t('assist.enabled')} desc={t('assist.enabledDesc')}>
          <Switch
            label={t('assist.enabled')}
            on={enabled}
            onChange={(aiEnabled) => set({ aiEnabled })}
          />
        </Setting>
      )}
      {enabled && (
        <>
          <Setting title={t('assist.provider')} desc={t('assist.providerDesc')}>
            {/* Liste déroulante : la place ne manque pas pour d'autres fournisseurs. */}
            <Select<AiProvider>
              className="settings-select ai-select"
              value={provider}
              onChange={(aiProvider) => set({ aiProvider })}
              aria-label={t('assist.provider')}
              options={AI_PROVIDERS.map((p) => ({
                value: p,
                label: t(`assist.providers.${p}`),
                icon: <AiProviderMark provider={p} />,
              }))}
            />
          </Setting>
          {provider === 'copilot' ? (
            <CopilotSettings />
          ) : provider === 'local' ? (
            <LocalSettings />
          ) : provider === 'compatible' ? (
            <CompatibleSettings />
          ) : (
            <KeyedSettings key={provider} provider={provider} />
          )}
          <McpSettings />
        </>
      )}
    </div>
  );
}

/** Fournisseur à clé d'API : modèle et clé. */
function KeyedSettings({ provider }: { provider: AiKeyedService }) {
  const t = useT();
  const locale = useLocale();
  // Catalogue du kit : modèles proposés (prix en dollars par million de jetons), page des clés.
  const models = knownModels(provider);
  const info = providerInfo(provider);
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
  const tier = models.find((m) => m.id === model)?.tier;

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
          options={models.map((m) => ({
            value: m.id,
            label: m.name,
            hint: formatPrice(m, locale),
          }))}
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
              placeholder={info.keyPlaceholder ?? undefined}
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
          {info.keysUrl && (
            <button
              type="button"
              className="btn ghost"
              onClick={() => void openLink(info.keysUrl ?? '')}
            >
              <ExternalLink size={14} /> {t('assist.createKey')}
            </button>
          )}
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
  // Code à saisir sur GitHub (flux « device code »), tant que la connexion est en attente.
  const [device, setDevice] = useState<CopilotDeviceCode | null>(null);
  const cancelled = useRef(false);

  const detect = async () => {
    setDetecting(true);
    await loadCopilot();
    setDetecting(false);
  };
  // Recherche de la CLI à l'ouverture de la section (installée entre-temps ?).
  useEffect(() => {
    void loadCopilot();
  }, [loadCopilot]);

  const copyCode = (code: string) => {
    void navigator.clipboard.writeText(code);
    notify.flash(t('assist.copilot.codeCopied'));
  };
  const login = async () => {
    setLogging(true);
    cancelled.current = false;
    try {
      // Code reçu : copié et page de GitHub ouverte d'emblée, il ne reste qu'à le coller.
      await backend.copilotLogin((code) => {
        setDevice(code);
        copyCode(code.code);
        void openLink(code.url);
      });
      notify.success(t('assist.copilot.loggedIn'));
    } catch (error) {
      if (!cancelled.current) notify.error(t('assist.copilot.loginFailed'), error);
    } finally {
      // Compte connecté relu dans tous les cas (connexion faite sur GitHub).
      setDevice(null);
      await loadCopilot();
      setLogging(false);
    }
  };
  const cancelLogin = () => {
    cancelled.current = true;
    void backend.copilotLoginCancel();
  };

  const installed = !!copilot?.installed;
  const auth = installed ? (copilot?.auth ?? null) : null;
  const authDesc = !auth
    ? `${t('assist.copilot.notConnected')} ${t('assist.copilot.loginDesc')}`
    : auth.source === 'env'
      ? t('assist.copilot.viaEnv', { variable: auth.detail ?? '' })
      : auth.source === 'gh'
        ? t('assist.copilot.viaGh', { login: auth.login ?? '' })
        : auth.login
          ? t('assist.copilot.viaLogin', { login: auth.login })
          : t('assist.copilot.viaConfig');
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
      <Setting title={t('assist.copilot.login')} desc={authDesc}>
        <div className="ai-copilot-auth">
          {installed && (
            <span className={`badge ${auth ? 'ok' : 'warn'}`}>
              {auth ? <CircleCheck size={12} /> : <CircleAlert size={12} />}{' '}
              {auth
                ? auth.login
                  ? `@${auth.login}`
                  : t('assist.copilot.connected')
                : t('assist.copilot.disconnected')}
            </span>
          )}
          <button
            type="button"
            className={`btn${auth ? ' ghost' : ''}`}
            disabled={!installed || logging}
            onClick={() => void login()}
          >
            {logging ? <Spinner /> : <LogIn size={14} />}{' '}
            {logging
              ? t('assist.copilot.loggingIn')
              : auth
                ? t('assist.copilot.switchAccount')
                : t('assist.copilot.loginButton')}
          </button>
        </div>
      </Setting>
      {logging && (
        <div className="ai-device" role="status" aria-live="polite">
          {device ? (
            <>
              <div className="ai-device-head">
                <strong>{t('assist.copilot.deviceTitle')}</strong>
                <code className="ai-device-code">{device.code}</code>
              </div>
              <p className="desc faint">{t('assist.copilot.deviceHint')}</p>
            </>
          ) : (
            <p className="desc faint">{t('assist.copilot.loggingIn')}</p>
          )}
          <div className="row-gap">
            {device && (
              <>
                <button type="button" className="btn" onClick={() => copyCode(device.code)}>
                  <Copy size={14} /> {t('assist.copilot.copyCode')}
                </button>
                <button type="button" className="btn" onClick={() => void openLink(device.url)}>
                  <ExternalLink size={14} /> {t('assist.copilot.openDevice')}
                </button>
              </>
            )}
            <span className="grow" />
            <Spinner />
            <button type="button" className="btn ghost" onClick={cancelLogin}>
              {t('common.cancel')}
            </button>
          </div>
        </div>
      )}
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

/** État du serveur local : en cours de test, joignable (ses modèles) ou en erreur. */
type LocalCheck =
  { kind: 'checking' } | { kind: 'ok'; models: string[] } | { kind: 'error'; message: string };

/** Délai avant de tester une adresse en cours de saisie. */
const CHECK_DELAY = 600;

/**
 * Modèle local (LM Studio, Ollama, Jan, llama.cpp…) : serveur, adresse de son API et modèle,
 * choisi parmi ceux que le serveur propose. Aucune clé : rien ne quitte la machine.
 */
function LocalSettings() {
  const t = useT();
  const url = useSettings((s) => s.aiLocalUrl);
  const model = useSettings((s) => s.aiModels.local ?? '');
  const set = useSettings((s) => s.set);
  const [check, setCheck] = useState<LocalCheck>({ kind: 'checking' });
  // Astuce React : un compteur dans une ref écarte la réponse d'un test devenu obsolète
  // (adresse modifiée entre-temps) sans provoquer de rendu.
  const latest = useRef(0);
  // Serveur changé dans la liste : son premier modèle remplace celui de l'ancien serveur.
  const switched = useRef(false);

  const setModel = (local: string) =>
    set({ aiModels: { ...useSettings.getState().aiModels, local } });

  const run = async (endpoint: string, announce: boolean) => {
    const id = ++latest.current;
    setCheck({ kind: 'checking' });
    try {
      const models = await backend.aiLocalModels(endpoint);
      if (id !== latest.current) return;
      setCheck({ kind: 'ok', models });
      // Premier modèle proposé tant qu'aucun n'est choisi (ou après un changement de serveur).
      const current = useSettings.getState().aiModels.local?.trim();
      if (models[0] && (!current || (switched.current && !models.includes(current))))
        setModel(models[0]);
      switched.current = false;
      if (announce) notify.success(t('assist.local.connected', { count: models.length }));
    } catch (error) {
      if (id !== latest.current) return;
      setCheck({ kind: 'error', message: errorText(error) });
    }
  };

  // Test de l'adresse à l'ouverture et après chaque saisie (différé : pas une requête par
  // touche frappée).
  useEffect(() => {
    const timer = setTimeout(() => void run(url, false), CHECK_DELAY);
    return () => clearTimeout(timer);
    // `run` change à chaque rendu ; seule l'adresse relance le test.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [url]);

  const server = localServerOf(url);
  const models = check.kind === 'ok' ? check.models : [];
  const unknownModel = check.kind === 'ok' && !!model.trim() && !models.includes(model.trim());

  return (
    <>
      <Setting title={t('assist.local.server')} desc={t('assist.local.serverDesc')}>
        <Select<string>
          className="settings-select ai-select"
          value={server?.id ?? 'custom'}
          onChange={(id) => {
            const preset = LOCAL_SERVERS.find((s) => s.id === id);
            if (!preset) return;
            switched.current = true;
            set({ aiLocalUrl: preset.url });
          }}
          aria-label={t('assist.local.server')}
          options={[
            ...LOCAL_SERVERS.map((s) => ({ value: s.id, label: s.name, hint: s.url })),
            { value: 'custom', label: t('assist.local.custom') },
          ]}
        />
      </Setting>
      <div className="setting column">
        <div>
          <div>{t('assist.local.url')}</div>
          <div className="desc">
            {check.kind === 'checking' ? (
              t('assist.local.checking')
            ) : check.kind === 'ok' ? (
              <span className="badge ok">
                <Check size={11} /> {t('assist.local.reachable', { count: check.models.length })}
              </span>
            ) : (
              <span className="ai-local-error">
                <CircleAlert size={12} /> {check.message}
              </span>
            )}
          </div>
        </div>
        <form
          className="input-row"
          onSubmit={(e) => {
            e.preventDefault();
            void run(url, true);
          }}
        >
          <div className="input-icon grow">
            <Link2 size={14} />
            <input
              className="input mono"
              value={url}
              spellCheck={false}
              autoComplete="off"
              placeholder={LOCAL_SERVERS[0].url}
              aria-label={t('assist.local.url')}
              onChange={(e) => set({ aiLocalUrl: e.target.value })}
            />
          </div>
          <button type="submit" className="btn" disabled={check.kind === 'checking'}>
            {check.kind === 'checking' ? <Spinner /> : <PlugZap size={14} />}{' '}
            {t('assist.local.test')}
          </button>
        </form>
        {server && (
          <div className="ai-key-actions">
            <button type="button" className="btn ghost" onClick={() => void openLink(server.site)}>
              <ExternalLink size={14} /> {t('assist.local.download', { name: server.name })}
            </button>
          </div>
        )}
      </div>
      <Setting
        title={t('assist.model')}
        desc={
          unknownModel
            ? t('assist.local.unknownModel')
            : check.kind === 'ok' && !models.length
              ? t('assist.local.noModels')
              : t('assist.local.modelDesc')
        }
      >
        <Combobox
          className="input mono"
          style={{ width: 240 }}
          value={model}
          suggestions={models}
          placeholder={t('assist.local.modelPlaceholder')}
          spellCheck={false}
          aria-label={t('assist.model')}
          onChange={(value) => setModel(value.trim())}
        />
      </Setting>
      <p className="desc faint ai-copilot-note">{t('assist.local.note')}</p>
    </>
  );
}

/**
 * Point d'accès compatible OpenAI (Azure OpenAI, Mistral, OpenRouter, passerelle
 * d'entreprise…), repris de Kodama : adresse, clé personnelle (au trousseau, comme les autres :
 * l'interface ne sait que si elle existe) et modèle, choisi parmi ceux qu'il propose.
 */
function CompatibleSettings() {
  const t = useT();
  const url = useSettings((s) => s.aiCompatibleUrl);
  const model = useSettings((s) => s.aiModels.compatible ?? '');
  const set = useSettings((s) => s.set);
  const status = useAssist((s) => s.status);
  const load = useAssist((s) => s.load);
  const [key, setKey] = useState('');
  const [busy, setBusy] = useState<'save' | 'test' | 'remove' | null>(null);
  // Modèles lus au dernier test (rien n'est demandé au point d'accès sans « Tester »).
  const [models, setModels] = useState<string[] | null>(null);

  useEffect(() => {
    void load();
  }, [load]);

  const saved = hasKey(status, 'compatible');
  const typed = key.trim();
  const setModel = (compatible: string) =>
    set({ aiModels: { ...useSettings.getState().aiModels, compatible } });

  const run = async (kind: 'save' | 'test' | 'remove', action: () => Promise<string>) => {
    setBusy(kind);
    try {
      notify.success(await action());
    } catch (error) {
      notify.error(
        t(kind === 'test' ? 'assist.compatible.testFailed' : 'assist.saveFailed'),
        error,
      );
    } finally {
      setBusy(null);
      void load();
    }
  };
  const save = () =>
    run('save', async () => {
      await backend.setAiKey('compatible', typed);
      setKey('');
      return t('assist.saved');
    });
  // Test : la liste des modèles (adresse joignable, clé acceptée).
  const test = () =>
    run('test', async () => {
      const list = await backend.aiLocalModels(url, 'compatible', typed || null);
      setModels(list);
      if (list[0] && !useSettings.getState().aiModels.compatible?.trim()) setModel(list[0]);
      return t('assist.compatible.connected', { count: list.length });
    });
  const remove = () =>
    run('remove', async () => {
      await backend.setAiKey('compatible', null);
      return t('assist.removed');
    });

  return (
    <>
      <div className="setting column">
        <div>
          <div>{t('assist.local.url')}</div>
          <div className="desc">{t('assist.compatible.urlDesc')}</div>
          <div className="desc faint">
            {t('assist.compatible.examples', { list: COMPATIBLE_EXAMPLES.join(' · ') })}
          </div>
        </div>
        <div className="input-icon grow">
          <Link2 size={14} />
          <input
            className="input mono"
            value={url}
            spellCheck={false}
            autoComplete="off"
            placeholder={COMPATIBLE_EXAMPLES[0]}
            aria-label={t('assist.local.url')}
            onChange={(e) => set({ aiCompatibleUrl: e.target.value })}
          />
        </div>
      </div>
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
              placeholder="sk-…"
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
            disabled={!url.trim() || (!typed && !saved) || !!busy}
            onClick={() => void test()}
          >
            {busy === 'test' ? <Spinner /> : <PlugZap size={14} />} {t('assist.local.test')}
          </button>
        </form>
        {saved && (
          <div className="ai-key-actions">
            <button
              type="button"
              className="btn ghost danger-text"
              disabled={!!busy}
              onClick={() => void remove()}
            >
              {busy === 'remove' ? <Spinner /> : <Trash2 size={14} />} {t('assist.remove')}
            </button>
          </div>
        )}
      </div>
      <Setting title={t('assist.model')} desc={t('assist.compatible.modelDesc')}>
        <Combobox
          className="input mono"
          style={{ width: 240 }}
          value={model}
          suggestions={models ?? []}
          placeholder={t('assist.local.modelPlaceholder')}
          spellCheck={false}
          aria-label={t('assist.model')}
          onChange={(value) => setModel(value.trim())}
        />
      </Setting>
      <p className="desc faint ai-copilot-note">{t('assist.compatible.note')}</p>
    </>
  );
}
