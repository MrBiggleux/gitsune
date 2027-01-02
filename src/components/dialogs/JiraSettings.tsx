import { KeyRound, Plus, Trash2, Unplug, Zap } from 'lucide-react';
import { memo, useState } from 'react';
import { useT } from '../../i18n';
import { backend } from '../../lib/backend';
import { looksLocal, suggestDeployment } from '@bestiaire/connectors';
import { parseProjects, type JiraSiteSettings } from '../../lib/jira';
import type { JiraAuthKind, JiraDeployment } from '../../lib/types';
import { newJiraSiteId, useJira } from '../../store/jira';
import { useJiraIssues } from '../../store/jiraIssues';
import { errorText } from '../../store/toasts';
import { confirm } from '../../store/ui';
import { Select } from '../Select';
import { Segmented, Switch } from '../ui';

/**
 * Réglages › Liens et tickets › Jira (facultatif) : sites Jira, Cloud ou auto-hébergés, dont
 * les tickets cités dans les commits affichent titre, statut et assigné. Le jeton est envoyé
 * une fois au trousseau du système, puis l'interface ne le revoit jamais.
 */
export function JiraSettings() {
  const t = useT();
  const sites = useJira((s) => s.sites);
  const add = () =>
    useJira.getState().add({
      id: newJiraSiteId(),
      name: '',
      baseUrl: '',
      deployment: 'cloud',
      auth: 'basic',
      username: '',
      enabled: true,
      projects: [],
      scope: '',
      hasToken: false,
    });
  return (
    <>
      <h3>{t('jira.title')}</h3>
      <p className="desc">{t('jira.desc')}</p>
      <div className="trackers">
        {sites.map((site) => (
          <JiraSiteCard key={site.id} site={site} />
        ))}
      </div>
      <div className="tracker-actions">
        <button type="button" className="btn small" onClick={add}>
          <Plus size={14} /> {t('jira.add')}
        </button>
      </div>
    </>
  );
}

/** Choix d'authentification selon le type de site. */
const authOptions = (deployment: JiraDeployment): JiraAuthKind[] =>
  deployment === 'cloud' ? ['basic', 'none'] : ['bearer', 'basic', 'none'];

const JiraSiteCard = memo(function JiraSiteCard({ site }: { site: JiraSiteSettings }) {
  const t = useT();
  const update = (patch: Partial<JiraSiteSettings>) => {
    useJira.getState().update(site.id, patch);
    // Adresse, connexion… changées : les tickets seront redemandés.
    useJiraIssues.getState().reset(site.id);
  };
  const [token, setToken] = useState('');
  const [projects, setProjects] = useState(site.projects.join(', '));
  const [test, setTest] = useState<{ ok: boolean; text: string } | null>(null);
  const [testing, setTesting] = useState(false);
  const lastError = useJiraIssues((s) => s.errors[site.id]);
  const cloud = site.deployment === 'cloud';
  const authLabel = (auth: JiraAuthKind) =>
    auth === 'none'
      ? t('jira.authNone')
      : auth === 'bearer'
        ? t('jira.authBearer')
        : cloud
          ? t('jira.authBasicCloud')
          : t('jira.authBasicServer');

  const saveToken = async (value: string | null) => {
    try {
      await backend.jiraSetToken(site.id, site.baseUrl, value);
      update({ hasToken: !!value?.trim() });
      setToken('');
      setTest(null);
    } catch (error) {
      setTest({ ok: false, text: errorText(error) });
    }
  };
  const runTest = async () => {
    setTesting(true);
    try {
      const info = await backend.jiraTest(site);
      const server = t('jira.serverInfo', {
        title: info.serverTitle ?? 'Jira',
        version: info.version ?? '',
      }).trim();
      // Un site déclaré auto-hébergé qui est en fait Jira Cloud (adresse personnalisée, ou
      // type choisi pour l'option « réseau local ») : le kit s'en accommode, on le dit.
      const cloudHint =
        !cloud && info.deploymentType?.toLowerCase() === 'cloud'
          ? ` · ${t('jira.cloudDetected')}`
          : '';
      setTest({
        ok: true,
        text: `${info.user ? t('jira.connected', { user: info.user }) : t('jira.connectedAnonymous')} · ${server}${cloudHint}`,
      });
      // Le test réussi lève la pause après erreur : les tickets sont redemandés tout de suite.
      useJiraIssues.getState().reset(site.id);
    } catch (error) {
      setTest({ ok: false, text: errorText(error) });
    } finally {
      setTesting(false);
    }
  };

  return (
    <div className={`tracker jira-site${site.enabled ? '' : ' off'}`}>
      <div className="tracker-head">
        <Switch
          label={t('jira.enabled')}
          on={site.enabled}
          onChange={(enabled) => update({ enabled })}
        />
        <input
          className="input tracker-name"
          placeholder={t('jira.name')}
          value={site.name}
          onChange={(e) => update({ name: e.target.value })}
        />
        <button
          type="button"
          className="icon-btn small"
          title={t('jira.remove')}
          onClick={() =>
            confirm({
              title: t('jira.removeTitle', { name: site.name || site.baseUrl || 'Jira' }),
              message: t('jira.removeMessage'),
              confirm: t('common.delete'),
              danger: true,
              onConfirm: () => useJira.getState().remove(site.id),
            })
          }
        >
          <Trash2 size={14} />
        </button>
      </div>
      <label className="tracker-field">
        <span>{t('jira.url')}</span>
        <input
          className="input mono"
          placeholder={t('jira.urlPlaceholder')}
          value={site.baseUrl}
          spellCheck={false}
          onChange={(e) => update({ baseUrl: e.target.value })}
          // Type proposé d'après l'adresse (*.atlassian.net : Cloud), et l'option « réseau
          // local » pour une adresse privée en clair : l'utilisateur garde le choix.
          onBlur={(e) => {
            const url = e.target.value;
            if (!url.trim()) return;
            const deployment = suggestDeployment(url);
            const patch: Partial<JiraSiteSettings> = {};
            if (deployment !== site.deployment) {
              Object.assign(patch, { deployment, auth: authOptions(deployment)[0] });
            }
            if (looksLocal(url) && !site.localNetwork) patch.localNetwork = true;
            if (Object.keys(patch).length) update(patch);
          }}
        />
      </label>
      <div className="tracker-field">
        <span>{t('jira.deployment')}</span>
        <Segmented<JiraDeployment>
          value={site.deployment}
          onChange={(deployment) =>
            update({
              deployment,
              auth: authOptions(deployment).includes(site.auth)
                ? site.auth
                : authOptions(deployment)[0],
            })
          }
          options={[
            { value: 'cloud', label: t('jira.cloud') },
            { value: 'server', label: t('jira.server') },
          ]}
        />
      </div>
      {/* Pour tout type de site : un Jira Cloud derrière un VPN ou un proxy d'entreprise
          (Zscaler…) répond lui aussi par une adresse privée, refusée sans cette option. */}
      <div className="tracker-field">
        <span>{t('jira.localNetwork')}</span>
        <div className="jira-token-col">
          <Switch
            label={t('jira.localNetworkLabel')}
            on={!!site.localNetwork}
            onChange={(localNetwork) => update({ localNetwork })}
          />
          <span className="faint jira-help">{t('jira.localNetworkHelp')}</span>
        </div>
      </div>
      <div className="tracker-field">
        <span>{t('jira.auth')}</span>
        <Select<JiraAuthKind>
          className="settings-select"
          value={site.auth}
          onChange={(auth) => update({ auth })}
          options={authOptions(site.deployment).map((auth) => ({
            value: auth,
            label: authLabel(auth),
          }))}
        />
      </div>
      {site.auth === 'basic' && (
        <label className="tracker-field">
          <span>{cloud ? t('jira.email') : t('jira.username')}</span>
          <input
            className="input"
            value={site.username}
            autoComplete="off"
            spellCheck={false}
            onChange={(e) => update({ username: e.target.value })}
          />
        </label>
      )}
      {site.auth !== 'none' && (
        <div className="tracker-field">
          <span>{site.auth === 'basic' && !cloud ? t('jira.password') : t('jira.token')}</span>
          <div className="jira-token-col">
            <div className="jira-token">
              <input
                className="input"
                type="password"
                autoComplete="new-password"
                value={token}
                placeholder={site.hasToken ? t('jira.tokenSaved') : ''}
                onChange={(e) => setToken(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && token.trim() && void saveToken(token)}
              />
              <button
                type="button"
                className="btn small"
                disabled={!token.trim()}
                onClick={() => void saveToken(token)}
              >
                <KeyRound size={13} /> {t('jira.saveToken')}
              </button>
              {site.hasToken && (
                <button
                  type="button"
                  className="icon-btn small"
                  title={t('jira.forgetToken')}
                  aria-label={t('jira.forgetToken')}
                  onClick={() => void saveToken(null)}
                >
                  <Unplug size={14} />
                </button>
              )}
            </div>
            <span className="faint jira-help">
              {cloud ? t('jira.tokenHelpCloud') : t('jira.tokenHelpServer')}
            </span>
          </div>
        </div>
      )}
      <label className="tracker-field">
        <span>{t('jira.projects')}</span>
        <input
          className="input mono"
          placeholder={t('jira.projectsPlaceholder')}
          value={projects}
          spellCheck={false}
          onChange={(e) => setProjects(e.target.value)}
          onBlur={() => {
            const parsed = parseProjects(projects);
            setProjects(parsed.join(', '));
            update({ projects: parsed });
          }}
        />
      </label>
      <label className="tracker-field">
        <span>{t('jira.scope')}</span>
        <input
          className="input"
          placeholder={t('jira.scopePlaceholder')}
          value={site.scope}
          onChange={(e) => update({ scope: e.target.value })}
        />
      </label>
      <div className="jira-test">
        <button
          type="button"
          className="btn small"
          disabled={testing || !site.baseUrl.trim()}
          onClick={() => void runTest()}
        >
          <Zap size={13} /> {testing ? t('jira.testing') : t('jira.test')}
        </button>
        {(test ?? (lastError ? { ok: false, text: lastError } : null)) && (
          <span className={(test?.ok ?? false) ? 'jira-test-ok' : 'jira-test-error'}>
            {test?.text ?? lastError}
          </span>
        )}
      </div>
    </div>
  );
});
