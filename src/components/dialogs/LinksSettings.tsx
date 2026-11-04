import { Plus, Trash2 } from 'lucide-react';
import { useMemo, useState } from 'react';
import { useT } from '../../i18n';
import { compileTracker, TRACKER_PRESETS, trackerRules, type IssueTracker } from '../../lib/links';
import { useSettings } from '../../store/settings';
import { confirm } from '../../store/ui';
import { LinkedText } from '../LinkedText';
import { JiraSettings } from './JiraSettings';
import { openMenuBelow } from '../Menu';
import { Setting, Switch } from '../ui';

const newId = () => `it${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

/**
 * Réglages > Liens et tickets : références automatiques selon l'hébergeur, règles
 * personnalisées (motif, URL, portée) et zone d'essai.
 */
export function LinksSettings() {
  const t = useT();
  const { autoIssueLinks, issueTrackers, set } = useSettings();
  const [sample, setSample] = useState(t('links.sampleText'));

  const update = (id: string, patch: Partial<IssueTracker>) =>
    set({ issueTrackers: issueTrackers.map((r) => (r.id === id ? { ...r, ...patch } : r)) });
  const add = (preset?: (typeof TRACKER_PRESETS)[number]) =>
    set({
      issueTrackers: [
        ...issueTrackers,
        {
          id: newId(),
          name: preset?.name ?? '',
          pattern: preset?.pattern ?? '',
          url: preset?.url ?? '',
          enabled: true,
          scope: '',
        },
      ],
    });
  // Essai : toutes les règles actives, sans tenir compte de leur portée.
  const rules = useMemo(
    () =>
      trackerRules(
        issueTrackers.map((r) => ({ ...r, scope: '' })),
        [],
      ),
    [issueTrackers],
  );

  return (
    <div className="settings-section">
      <h3>{t('links.title')}</h3>
      <Setting title={t('links.auto')} desc={t('links.autoDesc')}>
        <Switch
          label={t('links.auto')}
          on={autoIssueLinks}
          onChange={(v) => set({ autoIssueLinks: v })}
        />
      </Setting>

      <h3>{t('links.trackers')}</h3>
      <p className="desc">{t('links.trackersDesc')}</p>
      <div className="trackers">
        {issueTrackers.map((r) => {
          const invalid = !!r.pattern && !compileTracker(r);
          return (
            <div key={r.id} className={`tracker${r.enabled ? '' : ' off'}`}>
              <div className="tracker-head">
                <Switch
                  label={t('links.enabled')}
                  on={r.enabled}
                  onChange={(enabled) => update(r.id, { enabled })}
                />
                <input
                  className="input tracker-name"
                  placeholder={t('links.name')}
                  value={r.name}
                  onChange={(e) => update(r.id, { name: e.target.value })}
                />
                <button
                  type="button"
                  className="icon-btn small"
                  title={t('common.delete')}
                  onClick={() =>
                    confirm({
                      title: t('links.deleteTitle', { name: r.name.trim() || t('links.unnamed') }),
                      message: t('links.deleteMessage'),
                      confirm: t('common.delete'),
                      danger: true,
                      onConfirm: () =>
                        set({
                          issueTrackers: useSettings
                            .getState()
                            .issueTrackers.filter((x) => x.id !== r.id),
                        }),
                    })
                  }
                >
                  <Trash2 size={14} />
                </button>
              </div>
              <label className="tracker-field">
                <span>{t('links.pattern')}</span>
                <input
                  className={`input mono${invalid ? ' invalid' : ''}`}
                  placeholder="\b([A-Z]+-\d+)\b"
                  value={r.pattern}
                  spellCheck={false}
                  onChange={(e) => update(r.id, { pattern: e.target.value })}
                />
              </label>
              {invalid && <span className="tracker-error">{t('links.invalid')}</span>}
              <label className="tracker-field">
                <span>{t('links.url')}</span>
                <input
                  className="input mono"
                  placeholder="https://exemple.atlassian.net/browse/$1"
                  value={r.url}
                  spellCheck={false}
                  onChange={(e) => update(r.id, { url: e.target.value })}
                />
              </label>
              <label className="tracker-field">
                <span>{t('links.scope')}</span>
                <input
                  className="input"
                  placeholder={t('links.scopePlaceholder')}
                  value={r.scope}
                  onChange={(e) => update(r.id, { scope: e.target.value })}
                />
              </label>
            </div>
          );
        })}
      </div>
      <div className="tracker-actions">
        <button type="button" className="btn small" onClick={() => add()}>
          <Plus size={14} /> {t('links.add')}
        </button>
        <button
          type="button"
          className="btn small ghost"
          onClick={(e) =>
            openMenuBelow(
              e.currentTarget,
              TRACKER_PRESETS.map((preset) => ({ label: preset.name, onClick: () => add(preset) })),
            )
          }
        >
          {t('links.presets')}
        </button>
      </div>

      <JiraSettings />

      <h3>{t('links.test')}</h3>
      <textarea
        className="textarea"
        rows={2}
        value={sample}
        onChange={(e) => setSample(e.target.value)}
      />
      <div className="tracker-preview">
        <LinkedText text={sample} rules={rules} />
      </div>
    </div>
  );
}
