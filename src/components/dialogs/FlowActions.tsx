import { motion } from 'motion/react';
import { Flag, GitBranch, GitMerge, Play } from 'lucide-react';
import { useState } from 'react';
import { useT } from '../../i18n';
import { backend } from '../../lib/backend';
import type { FlowConfig, FlowKind } from '../../lib/types';
import { useRepo, useRepos } from '../../store/repos';
import { attempt, notify } from '../../store/toasts';
import { Empty, Field, Segmented } from '../ui';
import { refNameError } from './refName';

/** Types de branches Git Flow et branche de départ (libellés : `dialogs.flow.kinds.*`). */
const KINDS: { kind: FlowKind; from: 'develop' | 'master' }[] = [
  { kind: 'feature', from: 'develop' },
  { kind: 'bugfix', from: 'develop' },
  { kind: 'release', from: 'develop' },
  { kind: 'hotfix', from: 'master' },
  { kind: 'support', from: 'master' },
];

type Tab = 'start' | 'finish';

/**
 * Démarrer ou terminer une branche Git Flow (paramètres du dépôt › Git Flow). `start` :
 * type proposé d'emblée (menu Git Flow de la barre d'outils) ; « finish » : l'onglet des
 * branches en cours. `onDone` : après l'action (la fenêtre se ferme pour travailler).
 */
export function FlowActions({
  path,
  config,
  start,
  onClose,
}: {
  path: string;
  config: FlowConfig;
  start?: FlowKind | 'finish';
  onClose: () => void;
}) {
  const t = useT();
  const refs = useRepo(path)?.refs ?? [];
  const flowBranches = refs.filter(
    (r) =>
      r.kind === 'local' &&
      KINDS.some(
        ({ kind }) => config.prefixes[kind] && r.shorthand.startsWith(config.prefixes[kind]),
      ),
  );
  const [tab, setTab] = useState<Tab>(
    start === 'finish' && flowBranches.length ? 'finish' : 'start',
  );
  const [kind, setKind] = useState<FlowKind>(start && start !== 'finish' ? start : 'feature');
  const [name, setName] = useState('');
  const [finishing, setFinishing] = useState<string | null>(null);
  const [tagMessage, setTagMessage] = useState('');
  // Valeurs par défaut : préférences du dépôt (paramètres › Git Flow).
  const [keepBranch, setKeepBranch] = useState(config.keepBranches);

  const info = KINDS.find((k) => k.kind === kind)!;
  const kindLabel = (k: FlowKind) => t(`dialogs.flow.kinds.${k}`);
  const base = info.from === 'develop' ? config.develop : config.master;
  const fullName = `${config.prefixes[kind]}${name}`;
  const error = name ? refNameError(fullName) : null;
  const exists = refs.some((r) => r.kind === 'local' && r.shorthand === fullName);

  const kindOf = (branch: string) =>
    KINDS.find(({ kind: k }) => config.prefixes[k] && branch.startsWith(config.prefixes[k]))!.kind;

  return (
    <div className="flow-actions">
      <div className="flow-branches-line">
        <span className="ref-pill">{config.master}</span>
        <span className="faint">{t('dialogs.flow.production')}</span>
        <span className="ref-pill">{config.develop}</span>
        <span className="faint">{t('dialogs.flow.development')}</span>
        <span className="grow" />
        <Segmented<Tab>
          value={tab}
          onChange={setTab}
          options={[
            {
              value: 'start',
              label: (
                <>
                  <Play size={12} /> {t('dialogs.flow.start')}
                </>
              ),
            },
            {
              value: 'finish',
              label: (
                <>
                  <Flag size={12} /> {t('dialogs.flow.finish', { count: flowBranches.length })}
                </>
              ),
            },
          ]}
        />
      </div>

      {tab === 'start' ? (
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            if (!name || error || exists) return;
            onClose();
            const branch = await attempt(t('dialogs.flow.startFailed'), () =>
              backend.flowStart(path, kind, name),
            );
            await useRepos.getState().refresh(path);
            if (branch)
              notify.success(
                t('dialogs.flow.created', { branch }),
                t('dialogs.flow.createdFrom', { base }),
              );
          }}
        >
          <div className="flow-kinds">
            {KINDS.map((k) => (
              <button
                key={k.kind}
                type="button"
                className={`flow-kind${kind === k.kind ? ' selected' : ''}`}
                onClick={() => setKind(k.kind)}
              >
                {kind === k.kind && (
                  <motion.span layoutId="flow-kind-pill" className="flow-kind-pill" />
                )}
                <span>{kindLabel(k.kind)}</span>
              </button>
            ))}
          </div>
          <p className="muted flow-desc">{t(`dialogs.flow.desc.${kind}`)}</p>
          <Field
            label={t('dialogs.flow.name')}
            help={
              error
                ? t(error)
                : exists
                  ? t('dialogs.flow.exists')
                  : t('dialogs.flow.nameHelp', {
                      branch: fullName || `${config.prefixes[kind]}…`,
                      base,
                    })
            }
          >
            <div className="prefixed-input">
              <span className="mono faint">{config.prefixes[kind]}</span>
              <input
                autoFocus
                className={`input mono${error || exists ? ' invalid' : ''}`}
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder={
                  kind === 'release' || kind === 'hotfix'
                    ? '1.4.0'
                    : t('dialogs.flow.namePlaceholder')
                }
                spellCheck={false}
              />
            </div>
          </Field>
          <div className="form-actions">
            <span className="grow" />
            <button type="submit" className="btn primary" disabled={!name || !!error || exists}>
              <Play size={14} />
              {t('dialogs.flow.startKind', { kind: kindLabel(kind) })}
            </button>
          </div>
        </form>
      ) : flowBranches.length === 0 ? (
        <Empty icon={<GitBranch size={26} />} title={t('dialogs.flow.noBranches')} />
      ) : (
        <div className="flow-finish">
          {flowBranches.map((b) => {
            const k = kindOf(b.shorthand);
            const tagged = k === 'release' || k === 'hotfix';
            const selected = finishing === b.shorthand;
            const into = tagged
              ? t('dialogs.flow.intoBoth', { master: config.master, develop: config.develop })
              : k === 'support'
                ? '—'
                : config.develop;
            return (
              <div key={b.name} className={`flow-branch${selected ? ' selected' : ''}`}>
                <button
                  type="button"
                  className="flow-branch-head"
                  onClick={() => {
                    setFinishing(selected ? null : b.shorthand);
                    const version = b.shorthand.slice(config.prefixes[k].length);
                    setTagMessage(
                      tagged && config.tag ? t('dialogs.flow.tagPlaceholder', { version }) : '',
                    );
                  }}
                >
                  <span className="badge">{kindLabel(k)}</span>
                  <span className="mono ellipsis grow">{b.shorthand}</span>
                  {b.isHead && <span className="badge accent">{t('dialogs.flow.current')}</span>}
                  <span className="faint">→ {into}</span>
                </button>
                {selected && k !== 'support' && (
                  <motion.div
                    className="flow-branch-body"
                    initial={{ opacity: 0, height: 0 }}
                    animate={{ opacity: 1, height: 'auto' }}
                  >
                    {tagged && (
                      <Field
                        label={t('dialogs.flow.tagMessage')}
                        help={t('dialogs.flow.tagHelp', {
                          tag: `${config.versionTag}${b.shorthand.slice(config.prefixes[k].length)}`,
                        })}
                      >
                        <input
                          className="input"
                          value={tagMessage}
                          onChange={(e) => setTagMessage(e.target.value)}
                          placeholder={t('dialogs.flow.tagPlaceholder', {
                            version: b.shorthand.slice(config.prefixes[k].length),
                          })}
                        />
                      </Field>
                    )}
                    <label className="check">
                      <input
                        type="checkbox"
                        checked={keepBranch}
                        onChange={(e) => setKeepBranch(e.target.checked)}
                      />
                      {t('dialogs.flow.keepBranch')}
                    </label>
                    <div className="form-actions">
                      <span className="grow" />
                      <button
                        type="button"
                        className="btn primary"
                        onClick={async () => {
                          onClose();
                          const name = b.shorthand.slice(config.prefixes[k].length);
                          const result = await attempt(t('dialogs.flow.finishFailed'), () =>
                            backend.flowFinish(path, k, name, {
                              tagMessage: tagged ? tagMessage.trim() || undefined : undefined,
                              keepBranch,
                            }),
                          );
                          await useRepos.getState().refresh(path);
                          if (result === 'conflicts') {
                            notify.error(t('dialogs.flow.conflicts', { branch: b.shorthand }));
                            useRepos.getState().setView(path, { kind: 'conflicts', file: null });
                          } else if (result) {
                            notify.success(
                              t('dialogs.flow.finished', { branch: b.shorthand }),
                              t('dialogs.flow.mergedInto', { into }),
                            );
                          }
                        }}
                      >
                        <GitMerge size={14} />
                        {t('dialogs.flow.finishAndMerge')}
                      </button>
                    </div>
                  </motion.div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
