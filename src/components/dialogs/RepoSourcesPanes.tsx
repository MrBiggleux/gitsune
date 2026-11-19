import {
  ArrowDownToLine,
  CircleAlert,
  FileText,
  GitCompareArrows,
  HardDrive,
  Hand,
  Layers,
  PackageOpen,
  Trash2,
  Users,
  Wand2,
  Webhook,
} from 'lucide-react';
import { memo, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useT } from '../../i18n';
import { backend } from '../../lib/backend';
import type {
  RepoDeployInput,
  RepoDeployment,
  RepoDeploymentView,
  RepoItemKind,
  RepoMode,
  RepoSourceItem,
  RepoSourcesInfo,
  RepoTarget,
  SourceConflictFile,
} from '../../lib/types';
import {
  deploymentId,
  isPending,
  keyOf,
  repoSourcesActions,
  updateFor,
} from '../../store/repoSources';
import { blockKeyOf, isBlockTarget } from '../../lib/repoSources';
import { ruleOrigins } from '../../lib/deployRules';
import { reposByRoot, useDeployments } from '../../store/deployments';
import { repoName } from '../../store/recent';
import { useWorkspaces } from '../../store/workspaces';
import { attempt } from '../../store/toasts';
import { Select } from '../Select';
import { TextDiff } from '../TextDiff';
import { Segmented, Spinner } from '../ui';

/*
 * Page « Assistants IA » : éléments des sources partagées déployés dans le dépôt (liste,
 * détail, conflits) et formulaire de déploiement.
 */

/** Fichiers du dépôt écrits par un déploiement (rien pour des hooks locaux ou un lien). */
function deploymentFiles(d: RepoDeployment): string[] {
  if (isBlockTarget(d.target)) return [d.path];
  return Object.keys(d.files).sort();
}

const KIND_ICONS: Record<RepoItemKind, ReactNode> = {
  skill: <Wand2 size={14} />,
  hooks: <Webhook size={14} />,
  instruction: <FileText size={14} />,
};

/** Destinations proposées pour un fichier d'instructions. */
const INSTRUCTION_TARGETS: RepoTarget[] = [
  'agents-md',
  'claude-md',
  'copilot-instructions',
  'copilot-file',
  'claude-local-md',
];

/** Mode imposé par la destination (bloc dans un fichier commité, ou fichier personnel). */
function modeFor(target: RepoTarget, wanted: RepoMode): RepoMode {
  if (target === 'claude-local-md') return 'local';
  if (isBlockTarget(target)) return 'shared';
  return wanted;
}

function StatusBadge({ d }: { d: RepoDeploymentView }) {
  const t = useT();
  const ignored = d.status === 'update-available' && d.versionIgnored;
  return (
    <span
      className={`badge repo-dep-status ${ignored ? 'ignored' : d.status}`}
      title={d.detail ?? undefined}
    >
      {ignored ? t('sources.repo.versionIgnored') : t(`sources.repo.status.${d.status}`)}
    </span>
  );
}

/** Ligne de la liste (groupe « Sources partagées »). */
export const DeploymentRow = memo(function DeploymentRow({
  d,
  active,
  onSelect,
}: {
  d: RepoDeploymentView;
  active: boolean;
  onSelect: (id: string) => void;
}) {
  const t = useT();
  const id = deploymentId(d);
  return (
    <button
      type="button"
      className={`ai-row repo-dep-row${active ? ' active' : ''}`}
      onClick={() => onSelect(id)}
      title={[
        d.path,
        t(`sources.repo.targets.${d.target}`),
        d.byRule ? t('deployments.repoPage.byRule') : null,
      ]
        .filter(Boolean)
        .join('\n')}
    >
      <span className="ai-row-main">
        <span className="repo-dep-icon">{KIND_ICONS[d.kind]}</span>
        <span className="ai-row-title ellipsis">{d.item}</span>
        {d.status !== 'up-to-date' && <StatusBadge d={d} />}
      </span>
      <span className="ai-row-tools" aria-hidden>
        {d.byRule && <Layers size={13} className="repo-dep-rule" />}
        {d.mode === 'local' ? <HardDrive size={13} /> : <Users size={13} />}
      </span>
      <span className="ai-row-path mono ellipsis">{d.path}</span>
      <span className="ai-row-desc faint ellipsis">
        {[d.sourceName, d.versionLabel, t(`sources.repo.mode.${d.mode}`)]
          .filter(Boolean)
          .join(' · ')}
      </span>
    </button>
  );
});

/** Détail d'un élément déployé : version, mise à jour, conflit et diff, retrait. */
export function DeploymentPane({
  path,
  d,
  openable,
  onOpenFile,
  onOpenDeployments,
}: {
  path: string;
  d: RepoDeploymentView;
  /** Fichiers que l'éditeur de la page sait ouvrir. */
  openable: ReadonlySet<string>;
  onOpenFile: (rel: string) => void;
  /** Ouvre la vue « Déploiements » sur ce dépôt (ferme la fenêtre des paramètres). */
  onOpenDeployments: (sourceId: string) => void;
}) {
  const t = useT();
  const [diff, setDiff] = useState<SourceConflictFile[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const files = deploymentFiles(d);
  const modified = d.status === 'modified';
  const pending = isPending(d);
  const block = blockKeyOf(d);

  // Diff chargé : amené dans la vue (il s'affiche sous les explications).
  const diffRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (diff) diffRef.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }, [diff]);

  const toggleDiff = async () => {
    if (diff) return setDiff(null);
    setLoading(true);
    const found = await attempt(t('sources.repo.diffFailed'), () =>
      backend.repoDeploymentConflict(path, keyOf(d)),
    );
    setLoading(false);
    if (found) setDiff(found);
  };

  const run = async (action: () => Promise<unknown>) => {
    setBusy(true);
    try {
      await action();
      setDiff(null);
    } finally {
      setBusy(false);
    }
  };

  const linkMode = d.link ? t(`sources.deploy.mode.${d.link}`) : null;

  return (
    <div className="repo-dep">
      <div className="ai-editor-head">
        {KIND_ICONS[d.kind]}
        <span className="ellipsis repo-dep-title">{d.item}</span>
        <StatusBadge d={d} />
        <span className="grow" />
        <button
          type="button"
          className="icon-btn small danger"
          title={
            d.byRule
              ? `${t('sources.repo.remove')}\n${t('deployments.repoPage.replayHint')}`
              : t('sources.repo.remove')
          }
          disabled={busy}
          onClick={() => repoSourcesActions.remove(path, d)}
        >
          <Trash2 size={14} />
        </button>
      </div>
      <div className="repo-dep-body">
        <dl className="repo-dep-facts">
          <dt>{t('sources.repo.facts.source')}</dt>
          <dd>
            {d.sourceName}
            {d.versionLabel && <span className="faint"> · {d.versionLabel}</span>}
          </dd>
          <dt>{t('sources.repo.facts.target')}</dt>
          <dd>
            {t(`sources.repo.targets.${d.target}`)}
            {block && (
              <span className="badge ai-managed" title={t('sources.repo.blockTitle')}>
                <span className="ellipsis">
                  {t('sources.repo.blockBadge', { key: block, version: d.versionLabel ?? '' })}
                </span>
              </span>
            )}
          </dd>
          <dt>{t('sources.repo.facts.mode')}</dt>
          <dd>
            {d.mode === 'local' ? <HardDrive size={13} /> : <Users size={13} />}
            {t(`sources.repo.modeLong.${d.mode}`)}
            {linkMode && <span className="faint"> · {linkMode}</span>}
          </dd>
          <dt>{t('deployments.repoPage.origin')}</dt>
          <dd>
            {d.byRule ? (
              <>
                <Layers size={13} />
                {t('deployments.repoPage.byRule')}
              </>
            ) : (
              <>
                <Hand size={13} />
                {t('deployments.repoPage.manual')}
              </>
            )}
          </dd>
          <dt>{t('sources.repo.facts.files')}</dt>
          <dd className="repo-dep-files">
            {files.length ? (
              files.map((rel) => (
                <button
                  key={rel}
                  type="button"
                  className={`link-btn mono ellipsis${d.modified.includes(rel) ? ' modified' : ''}`}
                  disabled={!openable.has(rel)}
                  title={rel}
                  onClick={() => onOpenFile(rel)}
                >
                  {rel}
                </button>
              ))
            ) : (
              <span className="mono faint ellipsis" title={d.path}>
                {d.path}
              </span>
            )}
          </dd>
        </dl>

        {d.byRule && <RuleOriginCallout path={path} d={d} onOpen={onOpenDeployments} />}

        {pending && !modified && (
          <div className="repo-dep-callout update">
            <ArrowDownToLine size={15} />
            <div>
              <strong>
                {t('sources.repo.updateAvailable', {
                  version: d.availableLabel ?? '',
                  installed: d.versionLabel ?? '—',
                })}
              </strong>
              <p className="faint">
                {t(d.mode === 'shared' ? 'sources.repo.sharedHint' : 'sources.repo.localHint')}
              </p>
              <div className="repo-dep-actions">
                <button
                  type="button"
                  className="btn small primary"
                  disabled={busy}
                  onClick={() =>
                    void run(() => repoSourcesActions.apply(path, updateFor([d]), false))
                  }
                >
                  {t('sources.repo.apply')}
                </button>
                <DiffToggle open={!!diff} loading={loading} onClick={() => void toggleDiff()} />
                <button
                  type="button"
                  className="btn small ghost"
                  disabled={busy}
                  onClick={() => void run(() => repoSourcesActions.ignore(path, d.sourceId))}
                >
                  {t('sources.repo.ignore')}
                </button>
              </div>
            </div>
          </div>
        )}

        {modified && (
          <div className="repo-dep-callout conflict">
            <CircleAlert size={15} />
            <div>
              <strong>
                {d.update
                  ? t('sources.repo.conflictTitle', { version: d.availableLabel ?? '' })
                  : t('sources.repo.modifiedTitle')}
              </strong>
              <p className="faint">
                {t(d.update ? 'sources.repo.conflictHint' : 'sources.repo.modifiedHint', {
                  files: d.modified.join(', '),
                })}
              </p>
              <div className="repo-dep-actions">
                <button
                  type="button"
                  className="btn small"
                  disabled={busy}
                  onClick={() => void run(async () => repoSourcesActions.resolve(path, d, true))}
                >
                  {t('sources.repo.keepMine')}
                </button>
                <button
                  type="button"
                  className="btn small"
                  disabled={busy}
                  onClick={() => repoSourcesActions.resolve(path, d, false)}
                >
                  {t(d.update ? 'sources.repo.take' : 'sources.repo.restore')}
                </button>
                <DiffToggle open={!!diff} loading={loading} onClick={() => void toggleDiff()} />
              </div>
            </div>
          </div>
        )}

        {(d.status === 'orphan' || d.status === 'source-missing' || d.status === 'missing') && (
          <div className="repo-dep-callout warn">
            <CircleAlert size={15} />
            <p>{t(`sources.repo.statusHint.${d.status}`)}</p>
          </div>
        )}

        {d.status === 'up-to-date' && !pending && (
          <p className="faint repo-dep-ok">
            {t(d.mode === 'local' ? 'sources.repo.upToDateLocal' : 'sources.repo.upToDate')}
          </p>
        )}

        {diff && (
          <div className="repo-dep-diff" ref={diffRef}>
            {diff.length === 0 && <p className="faint">{t('sources.repo.diffNone')}</p>}
            {diff.map((f) => (
              <section key={f.path}>
                <h5 className="mono ellipsis" title={f.path}>
                  {f.path}
                  <span className="faint">
                    {t('sources.repo.diffLegend', {
                      version: d.availableLabel ?? d.versionLabel ?? '',
                    })}
                  </span>
                </h5>
                <TextDiff oldText={f.local} newText={f.incoming} label={f.path} />
              </section>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

/**
 * Élément posé par une règle : de quel espace il hérite (ou s'il n'est plus voulu), lien vers
 * la vue « Déploiements », et rappel qu'un retrait à la main sera rejoué.
 */
function RuleOriginCallout({
  path,
  d,
  onOpen,
}: {
  path: string;
  d: RepoDeploymentView;
  onOpen: (sourceId: string) => void;
}) {
  const t = useT();
  const rules = useDeployments((s) => s.rules);
  const loaded = useDeployments((s) => s.loaded);
  const scans = useWorkspaces((s) => s.scans);
  // Règles lues une fois (si la vue ne l'a pas déjà fait), sans calculer de plan.
  useEffect(() => {
    void useDeployments.getState().ensureRules();
  }, []);
  // Un seul élément montré à la fois : dépôts des espaces rassemblés ici, pas par ligne.
  const origin = useMemo(
    () =>
      ruleOrigins(rules, d.sourceId, { kind: d.kind, item: d.item }, path, reposByRoot(scans))[0] ??
      null,
    [rules, scans, d.sourceId, d.kind, d.item, path],
  );
  const where = !origin
    ? loaded
      ? t('deployments.repoPage.noRule')
      : null
    : origin.solo
      ? t('deployments.repoPage.solo')
      : t(`deployments.repoPage.state.${origin.state}`, { name: repoName(origin.root) });
  const wanted = origin?.state === 'inherited' || origin?.state === 'added';
  return (
    <div className="repo-dep-callout rule">
      <Layers size={15} />
      <div>
        <strong>{where ?? t('deployments.repoPage.byRule')}</strong>
        {(origin || loaded) && (
          <p className="faint">
            {t(
              wanted
                ? 'deployments.repoPage.replayHint'
                : origin
                  ? 'deployments.repoPage.notWantedHint'
                  : 'deployments.repoPage.noRuleHint',
            )}
          </p>
        )}
        <div className="repo-dep-actions">
          <button type="button" className="btn small" onClick={() => onOpen(d.sourceId)}>
            <PackageOpen size={13} />
            {t('deployments.repoPage.openView')}
          </button>
        </div>
      </div>
    </div>
  );
}

function DiffToggle({
  open,
  loading,
  onClick,
}: {
  open: boolean;
  loading: boolean;
  onClick: () => void;
}) {
  const t = useT();
  return (
    <button
      type="button"
      className={`btn small${open ? ' active' : ''}`}
      aria-pressed={open}
      onClick={onClick}
    >
      {loading ? <Spinner size={12} /> : <GitCompareArrows size={13} />}
      {t(open ? 'sources.repo.hideDiff' : 'sources.repo.showDiff')}
    </button>
  );
}

const itemId = (i: Pick<RepoSourceItem, 'kind' | 'item'>) => `${i.kind}|${i.item}`;

/** Déploie des éléments d'une source dans le dépôt : skills, hooks, instructions. */
export function DeployForm({
  path,
  info,
  onDone,
  onCancel,
}: {
  path: string;
  info: RepoSourcesInfo;
  onDone: (firstId: string | null) => void;
  onCancel: () => void;
}) {
  const t = useT();
  const offers = info.offers.filter((o) => o.items.length);
  const [sourceId, setSourceId] = useState(offers[0]?.sourceId ?? '');
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [skillTargets, setSkillTargets] = useState<RepoTarget[]>(['claude']);
  const [mode, setMode] = useState<RepoMode>('shared');
  const [instructionTarget, setInstructionTarget] = useState<RepoTarget>('agents-md');
  const [busy, setBusy] = useState(false);
  const offer = offers.find((o) => o.sourceId === sourceId);
  // Astuce React : un `Set` dérivé en `useMemo`, pour ne pas le reconstruire à chaque frappe.
  const deployed = useMemo(() => new Set(info.deployments.map(deploymentId)), [info]);

  const inputsFor = (i: RepoSourceItem): RepoDeployInput[] => {
    const base = { sourceId, kind: i.kind, item: i.item };
    if (i.kind === 'skill') return skillTargets.map((target) => ({ ...base, target, mode }));
    if (i.kind === 'hooks') return [{ ...base, target: 'hooks', mode }];
    return [{ ...base, target: instructionTarget, mode: modeFor(instructionTarget, mode) }];
  };
  const fresh = (i: RepoSourceItem) => inputsFor(i).filter((x) => !deployed.has(deploymentId(x)));
  const inputs = (offer?.items ?? []).filter((i) => picked.has(itemId(i))).flatMap(fresh);

  const toggle = (id: string, on: boolean) =>
    setPicked((p) => {
      const next = new Set(p);
      if (on) next.add(id);
      else next.delete(id);
      return next;
    });

  const submit = async () => {
    if (!inputs.length) return;
    setBusy(true);
    const done = await repoSourcesActions.deploy(path, inputs);
    setBusy(false);
    if (done) onDone(deploymentId(inputs[0]));
  };

  if (!offers.length)
    return (
      <div className="ai-placeholder faint">
        <PackageOpen size={22} />
        {t('sources.repo.noOffers')}
      </div>
    );

  const groups: { kind: RepoItemKind; items: RepoSourceItem[] }[] = (
    ['skill', 'instruction', 'hooks'] as const
  )
    .map((kind) => ({ kind, items: offer?.items.filter((i) => i.kind === kind) ?? [] }))
    .filter((g) => g.items.length);
  const hasPicked = (kind: RepoItemKind) =>
    offer?.items.some((i) => i.kind === kind && picked.has(itemId(i)));
  const forcedMode =
    hasPicked('instruction') && isBlockTarget(instructionTarget)
      ? modeFor(instructionTarget, mode)
      : null;

  return (
    <form
      className="repo-deploy"
      onSubmit={(e) => {
        e.preventDefault();
        void submit();
      }}
    >
      <div className="ai-editor-head">
        <PackageOpen size={15} />
        <strong className="ellipsis">{t('sources.repo.deployTitle')}</strong>
      </div>
      <div className="repo-dep-body">
        <label className="field">
          <span className="field-label">{t('sources.repo.source')}</span>
          <Select
            value={sourceId}
            onChange={(id) => {
              setSourceId(id);
              setPicked(new Set());
            }}
            options={offers.map((o) => ({
              value: o.sourceId,
              label: o.sourceName + (o.versionLabel ? ` · ${o.versionLabel}` : ''),
            }))}
          />
        </label>

        {groups.map(({ kind, items }) => (
          <fieldset key={kind} className="repo-deploy-group">
            <legend>
              {KIND_ICONS[kind]} {t(`sources.repo.kinds.${kind}`)}
            </legend>
            {items.map((i) => {
              const id = itemId(i);
              const left = fresh(i);
              const all = inputsFor(i).length > 0 && left.length === 0;
              return (
                <label key={id} className={`repo-deploy-item${all ? ' done' : ''}`}>
                  <input
                    type="checkbox"
                    checked={!all && picked.has(id)}
                    disabled={all}
                    onChange={(e) => toggle(id, e.target.checked)}
                  />
                  <span className="repo-deploy-text">
                    <span className="mono">{i.kind === 'hooks' ? i.title : i.item}</span>
                    {i.kind !== 'hooks' && i.description && (
                      <span className="faint ellipsis" title={i.description}>
                        {i.description}
                      </span>
                    )}
                  </span>
                  {all && <span className="badge">{t('sources.repo.alreadyDeployed')}</span>}
                </label>
              );
            })}
            {kind === 'skill' && (
              <div className="repo-deploy-targets">
                <span className="faint">{t('sources.repo.skillTargets')}</span>
                {(['claude', 'copilot'] as const).map((target) => (
                  <label key={target} className="check">
                    <input
                      type="checkbox"
                      checked={skillTargets.includes(target)}
                      onChange={(e) =>
                        setSkillTargets((list) =>
                          e.target.checked ? [...list, target] : list.filter((x) => x !== target),
                        )
                      }
                    />
                    <span>{t(`sources.repo.targets.${target}`)}</span>
                  </label>
                ))}
              </div>
            )}
            {kind === 'instruction' && (
              <label className="field repo-deploy-target">
                <span className="field-label">{t('sources.repo.instructionTarget')}</span>
                <Select<RepoTarget>
                  value={instructionTarget}
                  onChange={setInstructionTarget}
                  options={INSTRUCTION_TARGETS.map((target) => ({
                    value: target,
                    label: t(`sources.repo.targets.${target}`),
                  }))}
                />
                <span className="faint">{t(`sources.repo.targetHints.${instructionTarget}`)}</span>
              </label>
            )}
          </fieldset>
        ))}

        <div className="repo-deploy-mode">
          <span className="field-label">{t('sources.repo.facts.mode')}</span>
          <Segmented<RepoMode>
            value={mode}
            onChange={setMode}
            options={[
              {
                value: 'shared',
                label: (
                  <>
                    <Users size={13} /> {t('sources.repo.mode.shared')}
                  </>
                ),
              },
              {
                value: 'local',
                label: (
                  <>
                    <HardDrive size={13} /> {t('sources.repo.mode.local')}
                  </>
                ),
              },
            ]}
          />
          <p className="faint">{t(`sources.repo.modeHint.${mode}`)}</p>
          {forcedMode && forcedMode !== mode && (
            <p className="faint">
              {t('sources.repo.modeForced', {
                target: t(`sources.repo.targets.${instructionTarget}`),
                mode: t(`sources.repo.mode.${forcedMode}`),
              })}
            </p>
          )}
        </div>
      </div>
      <div className="ai-create-actions repo-deploy-foot">
        <span className="faint grow">
          {inputs.length ? t('sources.repo.toDeploy', { count: inputs.length }) : null}
        </span>
        <button type="button" className="btn small ghost" onClick={onCancel}>
          {t('ai.create.cancel')}
        </button>
        <button type="submit" className="btn small primary" disabled={busy || !inputs.length}>
          {busy ? <Spinner size={12} /> : <PackageOpen size={13} />}
          {t('sources.repo.deploy')}
        </button>
      </div>
    </form>
  );
}
