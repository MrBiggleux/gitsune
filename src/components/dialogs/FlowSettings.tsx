import { GitBranch, Play, Power, Save, Workflow } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { useT } from '../../i18n';
import { backend } from '../../lib/backend';
import type { FlowConfig, FlowKind } from '../../lib/types';
import { useRepos } from '../../store/repos';
import { attempt, notify } from '../../store/toasts';
import { confirm, useUi } from '../../store/ui';
import { Combobox } from '../Select';
import { Field, Setting, Spinner, Switch } from '../ui';
import { refNameError } from './refName';

const KINDS: FlowKind[] = ['feature', 'bugfix', 'release', 'hotfix', 'support'];

/**
 * Paramètres du dépôt › Git Flow : activation, branches permanentes, préfixes, préférences
 * de fin (garder la branche, taguer) et branches en cours. Mêmes clés `gitflow.*` que git
 * flow (AVH), dans .git/config.
 */
export function FlowSettings({ path }: { path: string }) {
  const t = useT();
  const [saved, setSaved] = useState<FlowConfig | null>(null);
  const [draft, setDraft] = useState<FlowConfig | null>(null);
  const [busy, setBusy] = useState(false);
  const refs = useRepos((s) => s.repos[path]?.refs);
  // Astuce React : dérivé des références en `useMemo`, recalculé seulement si elles changent.
  const locals = useMemo(
    () => (refs ?? []).filter((r) => r.kind === 'local').map((r) => r.shorthand),
    [refs],
  );

  useEffect(() => {
    let alive = true;
    backend.flowConfig(path).then(
      (config) => {
        if (!alive) return;
        setSaved(config);
        setDraft(config);
      },
      (e) => notify.error(t('gitflow.loadFailed'), e, { path }),
    );
    return () => {
      alive = false;
    };
  }, [path, t]);

  if (!saved || !draft) {
    return (
      <div className="list-placeholder">
        <Spinner size={16} /> {t('dialogs.flow.reading')}
      </div>
    );
  }

  const set = (patch: Partial<FlowConfig>) => setDraft({ ...draft, ...patch });
  const setPrefix = (kind: FlowKind, value: string) =>
    set({ prefixes: { ...draft.prefixes, [kind]: value } });
  const dirty = JSON.stringify(draft) !== JSON.stringify(saved);
  const invalid =
    !!refNameError(draft.master.trim()) ||
    !!refNameError(draft.develop.trim()) ||
    draft.master.trim() === draft.develop.trim();
  const active = saved.enabled
    ? (refs ?? []).filter(
        (r) =>
          r.kind === 'local' &&
          KINDS.some((k) => saved.prefixes[k] && r.shorthand.startsWith(saved.prefixes[k])),
      )
    : [];
  const kindOf = (branch: string) =>
    KINDS.find((k) => saved.prefixes[k] && branch.startsWith(saved.prefixes[k]))!;

  const reload = async () => {
    await useRepos.getState().refresh(path);
    void useRepos.getState().refreshExtras(path);
  };

  const save = async () => {
    setBusy(true);
    const result = await attempt(
      t(saved.enabled ? 'gitflow.saveFailed' : 'dialogs.flow.initFailed'),
      () => backend.flowInit(path, { ...draft, enabled: true }),
    );
    setBusy(false);
    if (!result) return;
    notify.success(t(saved.enabled ? 'gitflow.saved' : 'dialogs.flow.enabled'));
    setSaved(result);
    setDraft(result);
    await reload();
  };

  const disable = () =>
    confirm({
      title: t('gitflow.disableTitle'),
      message: t('gitflow.disableMessage'),
      confirm: t('gitflow.disable'),
      danger: true,
      onConfirm: async () => {
        const ok = await attempt(t('gitflow.disableFailed'), async () => {
          await backend.flowDisable(path);
          return true;
        });
        if (!ok) return;
        const config = await backend.flowConfig(path);
        setSaved(config);
        setDraft(config);
        notify.success(t('gitflow.disabled'));
        await reload();
      },
    });

  /** Aide d'une branche permanente : absente, elle sera créée à l'activation. */
  const branchHelp = (name: string, base: string) =>
    name.trim() && !locals.includes(name.trim()) ? t('gitflow.missingBranch', { base }) : undefined;

  return (
    <div className="settings-section flow-settings">
      <div className="flow-settings-head">
        <span className={`badge${saved.enabled ? ' ok' : ''}`}>
          <Workflow size={12} />
          {t(saved.enabled ? 'gitflow.on' : 'gitflow.off')}
        </span>
        {saved.enabled && (
          <>
            <span className="ref-pill">{saved.master}</span>
            <span className="faint">{t('dialogs.flow.production')}</span>
            <span className="ref-pill">{saved.develop}</span>
            <span className="faint">{t('dialogs.flow.development')}</span>
          </>
        )}
        <span className="grow" />
        {saved.enabled && (
          <button
            type="button"
            className="btn small"
            onClick={() => useUi.getState().open({ kind: 'flow', path })}
          >
            <Play size={13} />
            {t('gitflow.start')}
          </button>
        )}
      </div>
      <p className="faint gitignore-desc">{t('dialogs.flow.explain')}</p>

      <h3>{t('gitflow.branchesTitle')}</h3>
      <Setting
        title={t('dialogs.flow.master')}
        desc={branchHelp(draft.master, 'HEAD') ?? t('gitflow.masterDesc')}
      >
        <Combobox
          className="mono"
          style={{ width: 220 }}
          value={draft.master}
          suggestions={locals}
          spellCheck={false}
          onChange={(master) => set({ master })}
        />
      </Setting>
      <Setting
        title={t('dialogs.flow.develop')}
        desc={branchHelp(draft.develop, draft.master) ?? t('gitflow.developDesc')}
      >
        <Combobox
          className="mono"
          style={{ width: 220 }}
          value={draft.develop}
          suggestions={locals}
          spellCheck={false}
          onChange={(develop) => set({ develop })}
        />
      </Setting>
      {draft.master.trim() && draft.master.trim() === draft.develop.trim() && (
        <div className="callout warn">{t('gitflow.sameBranches')}</div>
      )}

      <h3>{t('gitflow.prefixesTitle')}</h3>
      <div className="form-grid flow-prefixes">
        {KINDS.map((kind) => (
          <Field
            key={kind}
            label={t('dialogs.flow.prefix', { kind: t(`dialogs.flow.kinds.${kind}`) })}
          >
            <input
              className="input mono"
              value={draft.prefixes[kind]}
              spellCheck={false}
              onChange={(e) => setPrefix(kind, e.target.value)}
            />
          </Field>
        ))}
        <Field label={t('dialogs.flow.versionTag')} help={t('dialogs.flow.versionTagHelp')}>
          <input
            className="input mono"
            value={draft.versionTag}
            spellCheck={false}
            onChange={(e) => set({ versionTag: e.target.value })}
          />
        </Field>
      </div>

      <h3>{t('gitflow.finishTitle')}</h3>
      <Setting title={t('gitflow.keep')} desc={t('gitflow.keepDesc')}>
        <Switch
          on={draft.keepBranches}
          onChange={(keepBranches) => set({ keepBranches })}
          label={t('gitflow.keep')}
        />
      </Setting>
      <Setting title={t('gitflow.tag')} desc={t('gitflow.tagDesc')}>
        <Switch on={draft.tag} onChange={(tag) => set({ tag })} label={t('gitflow.tag')} />
      </Setting>

      {saved.enabled && (
        <>
          <h3>{t('gitflow.active', { count: active.length })}</h3>
          {active.length ? (
            <div className="flow-active">
              {active.map((b) => (
                <span key={b.name} className="flow-active-branch">
                  <span className="badge">{t(`dialogs.flow.kinds.${kindOf(b.shorthand)}`)}</span>
                  <GitBranch size={12} />
                  <span className="mono">{b.shorthand}</span>
                </span>
              ))}
            </div>
          ) : (
            <p className="faint flow-none">{t('dialogs.flow.noBranches')}</p>
          )}
        </>
      )}

      <div className="form-actions">
        {saved.enabled && (
          <button type="button" className="btn ghost danger-text" disabled={busy} onClick={disable}>
            <Power size={14} />
            {t('gitflow.disable')}
          </button>
        )}
        <span className="grow" />
        <span className="faint flow-compat">{t('gitflow.compat')}</span>
        <button
          type="button"
          className="btn primary"
          disabled={busy || invalid || (saved.enabled && !dirty)}
          onClick={() => void save()}
        >
          {busy ? (
            <Spinner size={13} />
          ) : saved.enabled ? (
            <Save size={14} />
          ) : (
            <Workflow size={14} />
          )}
          {t(saved.enabled ? 'gitflow.save' : 'dialogs.flow.enable')}
        </button>
      </div>
    </div>
  );
}
