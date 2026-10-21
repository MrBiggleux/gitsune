import { motion } from 'motion/react';
import { Flag, GitBranch, GitMerge, Play, Workflow } from 'lucide-react';
import { useEffect, useState } from 'react';
import { backend } from '../../lib/backend';
import type { FlowConfig, FlowKind } from '../../lib/types';
import { useRepo, useRepos } from '../../store/repos';
import { attempt, notify } from '../../store/toasts';
import { Empty, Field, Modal, Segmented, Spinner } from '../ui';
import type { DialogProps } from './Dialogs';
import { refNameError } from './refName';

const KINDS: { kind: FlowKind; label: string; from: 'develop' | 'master'; desc: string }[] = [
  {
    kind: 'feature',
    label: 'Feature',
    from: 'develop',
    desc: 'Nouvelle fonctionnalité, fusionnée dans develop.',
  },
  {
    kind: 'bugfix',
    label: 'Bugfix',
    from: 'develop',
    desc: 'Correction pour la prochaine version, dans develop.',
  },
  {
    kind: 'release',
    label: 'Release',
    from: 'develop',
    desc: 'Préparation d’une version : fusionnée dans la production et develop, avec un tag.',
  },
  {
    kind: 'hotfix',
    label: 'Hotfix',
    from: 'master',
    desc: 'Correctif urgent de la production : fusionné dans la production et develop, avec un tag.',
  },
  {
    kind: 'support',
    label: 'Support',
    from: 'master',
    desc: 'Maintenance d’une ancienne version, à partir de la production.',
  },
];

const DEFAULT_CONFIG: FlowConfig = {
  enabled: false,
  master: 'main',
  develop: 'develop',
  prefixes: {
    feature: 'feature/',
    bugfix: 'bugfix/',
    release: 'release/',
    hotfix: 'hotfix/',
    support: 'support/',
  },
  versionTag: 'v',
};

type Tab = 'start' | 'finish';

export function FlowDialog({ dialog, open, onClose }: DialogProps<'flow'>) {
  const [config, setConfig] = useState<FlowConfig | null>(null);

  useEffect(() => {
    backend.flowConfig(dialog.path).then(setConfig, () => setConfig(DEFAULT_CONFIG));
  }, [dialog.path]);

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Git Flow"
      icon={<Workflow size={18} />}
      width={580}
      className="flow-dialog"
    >
      {!config ? (
        <div className="list-placeholder">
          <Spinner size={16} /> Lecture de la configuration…
        </div>
      ) : config.enabled ? (
        <FlowActions path={dialog.path} config={config} start={dialog.start} onClose={onClose} />
      ) : (
        <FlowInit path={dialog.path} initial={config} onDone={setConfig} />
      )}
    </Modal>
  );
}

function FlowInit({
  path,
  initial,
  onDone,
}: {
  path: string;
  initial: FlowConfig;
  onDone: (config: FlowConfig) => void;
}) {
  const refs = useRepo(path)?.refs ?? [];
  // Branche de production : main ou master, selon ce qui existe.
  const hasMain = refs.some((r) => r.kind === 'local' && r.shorthand === 'main');
  const hasMaster = refs.some((r) => r.kind === 'local' && r.shorthand === 'master');
  const [config, setConfig] = useState<FlowConfig>({
    ...DEFAULT_CONFIG,
    ...initial,
    master: hasMain || !hasMaster ? initial.master || 'main' : 'master',
  });
  const [busy, setBusy] = useState(false);
  const setPrefix = (kind: FlowKind, value: string) =>
    setConfig((c) => ({ ...c, prefixes: { ...c.prefixes, [kind]: value } }));

  return (
    <div className="flow-init">
      <div className="flow-explain">
        <GitBranch size={18} />
        <p>
          Git Flow organise le travail en deux branches permanentes — la <strong>production</strong>{' '}
          et <strong>develop</strong> — et des branches temporaires (features, releases, hotfixes)
          créées et fusionnées pour vous. Configuration compatible avec <code>git flow</code> (AVH).
        </p>
      </div>
      <div className="form-grid">
        <Field label="Branche de production">
          <input
            className="input mono"
            value={config.master}
            onChange={(e) => setConfig({ ...config, master: e.target.value })}
          />
        </Field>
        <Field label="Branche de développement" help="Créée depuis la production si absente">
          <input
            className="input mono"
            value={config.develop}
            onChange={(e) => setConfig({ ...config, develop: e.target.value })}
          />
        </Field>
        {KINDS.map(({ kind, label }) => (
          <Field key={kind} label={`Préfixe ${label}`}>
            <input
              className="input mono"
              value={config.prefixes[kind]}
              onChange={(e) => setPrefix(kind, e.target.value)}
            />
          </Field>
        ))}
        <Field label="Préfixe des tags de version" help="Ex. v → v1.2.0">
          <input
            className="input mono"
            value={config.versionTag}
            onChange={(e) => setConfig({ ...config, versionTag: e.target.value })}
          />
        </Field>
      </div>
      <div className="form-actions">
        <span className="grow" />
        <button
          type="button"
          className="btn primary"
          disabled={busy || !!refNameError(config.master) || !!refNameError(config.develop)}
          onClick={async () => {
            setBusy(true);
            const result = await attempt('Initialisation de Git Flow impossible', () =>
              backend.flowInit(path, { ...config, enabled: true }),
            );
            setBusy(false);
            await useRepos.getState().refresh(path);
            void useRepos.getState().refreshExtras(path);
            if (result) {
              notify.success('Git Flow activé');
              onDone(result);
            }
          }}
        >
          {busy ? <Spinner size={13} /> : <Workflow size={15} />}
          Activer Git Flow
        </button>
      </div>
    </div>
  );
}

function FlowActions({
  path,
  config,
  start,
  onClose,
}: {
  path: string;
  config: FlowConfig;
  start?: FlowKind;
  onClose: () => void;
}) {
  const refs = useRepo(path)?.refs ?? [];
  const flowBranches = refs.filter(
    (r) =>
      r.kind === 'local' &&
      KINDS.some(
        ({ kind }) => config.prefixes[kind] && r.shorthand.startsWith(config.prefixes[kind]),
      ),
  );
  const [tab, setTab] = useState<Tab>(start || !flowBranches.length ? 'start' : 'finish');
  const [kind, setKind] = useState<FlowKind>(start ?? 'feature');
  const [name, setName] = useState('');
  const [finishing, setFinishing] = useState<string | null>(null);
  const [tagMessage, setTagMessage] = useState('');
  const [keepBranch, setKeepBranch] = useState(false);

  const info = KINDS.find((k) => k.kind === kind)!;
  const fullName = `${config.prefixes[kind]}${name}`;
  const error = name ? refNameError(fullName) : null;
  const exists = refs.some((r) => r.kind === 'local' && r.shorthand === fullName);

  const kindOf = (branch: string) =>
    KINDS.find(({ kind: k }) => config.prefixes[k] && branch.startsWith(config.prefixes[k]))!.kind;

  return (
    <div className="flow-actions">
      <div className="flow-branches-line">
        <span className="ref-pill">{config.master}</span>
        <span className="faint">production</span>
        <span className="ref-pill">{config.develop}</span>
        <span className="faint">développement</span>
        <span className="grow" />
        <Segmented<Tab>
          value={tab}
          onChange={setTab}
          options={[
            {
              value: 'start',
              label: (
                <>
                  <Play size={12} /> Démarrer
                </>
              ),
            },
            {
              value: 'finish',
              label: (
                <>
                  <Flag size={12} /> Terminer ({flowBranches.length})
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
            const branch = await attempt('Démarrage impossible', () =>
              backend.flowStart(path, kind, name),
            );
            await useRepos.getState().refresh(path);
            if (branch)
              notify.success(
                `Branche ${branch} créée`,
                `depuis ${info.from === 'develop' ? config.develop : config.master}`,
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
                <span>{k.label}</span>
              </button>
            ))}
          </div>
          <p className="muted flow-desc">{info.desc}</p>
          <Field
            label="Nom"
            help={
              error ??
              (exists
                ? 'Cette branche existe déjà'
                : `Branche ${fullName || config.prefixes[kind] + '…'} depuis ${info.from === 'develop' ? config.develop : config.master}`)
            }
          >
            <div className="prefixed-input">
              <span className="mono faint">{config.prefixes[kind]}</span>
              <input
                autoFocus
                className={`input mono${error || exists ? ' invalid' : ''}`}
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder={kind === 'release' || kind === 'hotfix' ? '1.4.0' : 'connexion-oauth'}
                spellCheck={false}
              />
            </div>
          </Field>
          <div className="form-actions">
            <span className="grow" />
            <button type="submit" className="btn primary" disabled={!name || !!error || exists}>
              <Play size={14} />
              Démarrer {info.label.toLowerCase()}
            </button>
          </div>
        </form>
      ) : flowBranches.length === 0 ? (
        <Empty icon={<GitBranch size={26} />} title="Aucune branche Git Flow en cours" />
      ) : (
        <div className="flow-finish">
          {flowBranches.map((b) => {
            const k = kindOf(b.shorthand);
            const tagged = k === 'release' || k === 'hotfix';
            const selected = finishing === b.shorthand;
            const into = tagged
              ? `${config.master} et ${config.develop}`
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
                    setTagMessage('');
                  }}
                >
                  <span className="badge">{KINDS.find((x) => x.kind === k)!.label}</span>
                  <span className="mono ellipsis grow">{b.shorthand}</span>
                  {b.isHead && <span className="badge accent">actuelle</span>}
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
                        label="Message du tag"
                        help={`Tag ${config.versionTag}${b.shorthand.slice(config.prefixes[k].length)} ; vide : pas de tag`}
                      >
                        <input
                          className="input"
                          value={tagMessage}
                          onChange={(e) => setTagMessage(e.target.value)}
                          placeholder={`Version ${b.shorthand.slice(config.prefixes[k].length)}`}
                        />
                      </Field>
                    )}
                    <label className="check">
                      <input
                        type="checkbox"
                        checked={keepBranch}
                        onChange={(e) => setKeepBranch(e.target.checked)}
                      />
                      Garder la branche après la fusion
                    </label>
                    <div className="form-actions">
                      <span className="grow" />
                      <button
                        type="button"
                        className="btn primary"
                        onClick={async () => {
                          onClose();
                          const name = b.shorthand.slice(config.prefixes[k].length);
                          const result = await attempt('Fin de branche impossible', () =>
                            backend.flowFinish(path, k, name, {
                              tagMessage: tagged ? tagMessage.trim() || undefined : undefined,
                              keepBranch,
                            }),
                          );
                          await useRepos.getState().refresh(path);
                          if (result === 'conflicts') {
                            notify.error(`${b.shorthand} : conflits à résoudre`);
                            useRepos.getState().setView(path, { kind: 'conflicts', file: null });
                          } else if (result) {
                            notify.success(`${b.shorthand} terminée`, `fusionnée dans ${into}`);
                          }
                        }}
                      >
                        <GitMerge size={14} />
                        Terminer et fusionner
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
