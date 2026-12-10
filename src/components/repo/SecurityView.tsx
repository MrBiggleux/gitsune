import { useVirtualizer } from '@tanstack/react-virtual';
import {
  Archive,
  ArrowLeft,
  ExternalLink,
  FileJson,
  KeyRound,
  Package,
  ScanSearch,
  FileWarning,
  FolderOpen,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  TriangleAlert,
  Waypoints,
  X,
} from 'lucide-react';
import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useT } from '../../i18n';
import { isEngineError } from '../../i18n/errors';
import { backend } from '../../lib/backend';
import { formatBytes, relativeTime } from '../../lib/format';
import { openLink } from '../../lib/openLink';
import {
  compareAlerts,
  countBySeverity,
  fromCodeScanning,
  fromDependencyChange,
  fromSarif,
  fromSecurityAlert,
  groupProblems,
  openPullOf,
  referenceOf,
  repoRelative,
  SEVERITY_ORDER,
  type Problem,
  type ProblemGroup,
  type ProblemGrouping,
  type ProblemPlace,
} from '../../lib/security';
import type { Artifact, Severity } from '../../lib/types';
import { providerName } from '../../store/accounts';
import { mainBranchOf } from '../../store/mergeStates';
import { useRepo, useRepos } from '../../store/repos';
import {
  codeKey,
  useSecurity,
  type CompareFilter,
  type DependabotMode,
  type Loaded,
  type SecuritySection,
} from '../../store/security';
import { errorText } from '../../store/toasts';
import { useUi } from '../../store/ui';
import { Markdown } from '../Markdown';
import { Empty, Segmented, Spinner } from '../ui';
import { mainRemote } from '../../lib/mainRemote';

const NO_RULES: never[] = [];

/** Icône de chaque section (onglets de l'en-tête). */
const SECTION_ICONS: Record<SecuritySection, React.ReactNode> = {
  code: <ScanSearch size={13} />,
  dependabot: <Package size={13} />,
  secrets: <KeyRound size={13} />,
  sarif: <FileJson size={13} />,
};
/** Hauteurs des lignes de la liste (titre d'un groupe, problème). */
const GROUP_ROW = 30;
const ITEM_ROW = 48;

/**
 * Vue Sécurité d'un dépôt : alertes GitHub Advanced Security (code scanning de la branche,
 * de sa pull request ou de la branche par défaut, Dependabot, secret scanning) et résultats
 * d'un fichier SARIF, dans une même liste (par sévérité, règle ou fichier) et un même détail
 * (aide de la règle, chemin des données, ouverture du fichier à la bonne ligne). La branche
 * est comparée à la branche par défaut : alertes qu'elle introduit ou corrige, dépendances
 * qu'elle ajoute ou retire (dependency review). Les SARIF peuvent venir d'un artefact de la
 * CI. Chargée à la demande ; rien n'est lu chez GitHub avant son ouverture.
 */
export function SecurityView({ path }: { path: string }) {
  const t = useT();
  const repo = useRepo(path);
  const github = !!repo?.info?.remotes.some((r) => r.hosted?.provider === 'github');
  const branch = repo?.info?.head.branch ?? null;
  const pull = openPullOf(repo?.prs?.items, branch);
  const state = useSecurity((s) => s.repos[path]);
  const section: SecuritySection = state?.section ?? (github ? 'code' : 'sarif');
  const scope = state?.scope ?? 'branch';
  const reference = referenceOf(
    scope === 'pr' && !pull ? 'branch' : scope,
    branch,
    pull?.number ?? null,
  );
  // Base de la comparaison : la cible de la PR, sinon la branche principale (rien si la
  // branche courante est la principale).
  const main = mainBranchOf(path)?.name ?? null;
  const onMain = !!branch && branch === main;
  const base = pull?.targetBranch ?? (onMain ? null : main);
  // Comparaison avec la branche par défaut : pour sa PR, ou une branche autre que la principale.
  const comparing =
    section === 'code' && reference !== null && !(onMain && reference === `refs/heads/${branch}`);
  const compare: CompareFilter = comparing ? (state?.compare ?? 'all') : 'all';
  const mode: DependabotMode = branch ? (state?.dependabotMode ?? 'alerts') : 'alerts';
  const reviewing = section === 'dependabot' && mode === 'review';
  const reviewKey = base && branch && base !== branch ? `${base}...${branch}` : null;
  const [grouping, setGrouping] = useState<ProblemGrouping>('severity');
  const selected = state?.selected ?? null;
  const select = useCallback(
    (key: string | null) => useSecurity.getState().select(path, key),
    [path],
  );

  // Chargement de la section affichée (gardée quelques minutes : revenir ne relit pas).
  useEffect(() => {
    const store = useSecurity.getState();
    if (!github || section === 'sarif') return;
    if (section === 'code') {
      void store.loadCode(path, reference);
      // Branche ou PR : la branche par défaut et les alertes corrigées, pour comparer.
      if (reference !== null) {
        void store.loadCode(path, null);
        void store.loadCode(path, reference, false, 'fixed');
      }
    } else if (section === 'dependabot' && mode === 'review') {
      if (base && branch && base !== branch) void store.loadReview(path, base, branch);
    } else void store.loadAlerts(path, section);
  }, [path, github, section, reference, mode, base, branch]);

  const code = section === 'code' ? state?.code[codeKey(reference)] : undefined;
  const baseCode = comparing ? state?.code[codeKey(null)] : undefined;
  const fixedCode = comparing ? state?.code[codeKey(reference, 'fixed')] : undefined;
  const review = reviewing && reviewKey ? state?.review[reviewKey] : undefined;
  const alerts =
    section === 'dependabot' && !reviewing
      ? state?.dependabot
      : section === 'secrets'
        ? state?.secrets
        : null;
  const sarif = state?.sarif ?? null;

  // Astuce React : `useMemo` ne recalcule la liste que si les données changent, pas à
  // chaque sélection d'un problème.
  const codeData = code?.data;
  const baseData = baseCode?.data;
  const fixedData = fixedCode?.data;
  const reviewData = review?.data;
  const alertData = alerts?.data;
  const report = sarif?.report;
  const comparison = useMemo(
    () => compareAlerts(codeData?.items, baseData?.items, fixedData?.items),
    [codeData, baseData, fixedData],
  );
  const problems = useMemo<Problem[]>(() => {
    if (section === 'sarif') return report ? fromSarif(report) : [];
    if (section === 'code') {
      if (compare === 'fixed')
        return comparison?.fixed.map((a) => fromCodeScanning(a, 'fixed')) ?? [];
      const all =
        codeData?.items.map((a) =>
          fromCodeScanning(a, comparison?.introduced.has(a.number) ? 'introduced' : null),
        ) ?? [];
      return compare === 'introduced' ? all.filter((p) => p.status === 'introduced') : all;
    }
    if (reviewing) return reviewData?.changes.map(fromDependencyChange) ?? [];
    return alertData?.items.map(fromSecurityAlert) ?? [];
  }, [section, compare, comparison, codeData, reviewing, reviewData, alertData, report]);
  const groups = useMemo(() => groupProblems(problems, grouping), [problems, grouping]);
  const counts = useMemo(() => countBySeverity(problems), [problems]);
  const current = problems.find((p) => p.key === selected) ?? null;

  // État de la liste : celles qu'il faut pour l'afficher (la comparaison en demande trois).
  const needed: (Loaded<unknown> | null | undefined)[] =
    section === 'code'
      ? compare === 'all'
        ? [code]
        : [code, baseCode, fixedCode]
      : reviewing
        ? [review]
        : [alerts];
  const loading = needed.some((l) => !l || l.loading);
  const error = needed.find((l) => l?.error)?.error ?? null;
  const truncated = needed.some((l) => (l?.data as { truncated?: boolean } | null)?.truncated);

  const refresh = () => {
    const store = useSecurity.getState();
    if (section === 'code') {
      void store.loadCode(path, reference, true);
      if (reference !== null) {
        void store.loadCode(path, null, true);
        void store.loadCode(path, reference, true, 'fixed');
      }
    } else if (section === 'sarif') {
      if (sarif?.artifact) void store.openArtifact(path, sarif.artifact);
      else if (sarif) void store.openSarif(path, sarif.file);
    } else if (reviewing) {
      if (base && branch && reviewKey) void store.loadReview(path, base, branch, true);
    } else void store.loadAlerts(path, section, true);
  };
  // Comme le moteur : le remote principal s'il est sur GitHub, sinon le premier sur GitHub.
  const remotes = repo?.info?.remotes ?? [];
  const mainHost = mainRemote(remotes)?.hosted;
  const hosted =
    (mainHost?.provider === 'github' ? mainHost : null) ??
    remotes.find((r) => r.hosted?.provider === 'github')?.hosted ??
    null;
  const repoUrl = hosted?.webUrl;
  const sections: SecuritySection[] = github
    ? ['code', 'dependabot', 'secrets', 'sarif']
    : ['sarif'];
  const busy = section === 'sarif' ? !!sarif?.loading : loading && section !== 'dependabot';

  return (
    <div className="security">
      {/* En-tête commun aux vues du dépôt (pull requests, issues, agents) : retour au
          graphe, icône et titre, dépôt, onglets, puis actualiser et ouvrir chez GitHub. */}
      <div className="prs-header">
        <button
          type="button"
          className="icon-btn"
          title={t('security.back')}
          onClick={() => useRepos.getState().setView(path, { kind: 'graph' })}
        >
          <ArrowLeft size={17} />
        </button>
        <ShieldAlert size={16} className="accent-icon" />
        <h3>{t('security.title')}</h3>
        {hosted && (
          <span className="badge">
            {providerName(hosted.provider)} · {hosted.owner}/{hosted.name}
          </span>
        )}
        <Segmented<SecuritySection>
          value={section}
          onChange={(next) => useSecurity.getState().setSection(path, next)}
          options={sections.map((s) => ({
            value: s,
            label: (
              <span className="seg-label">
                {SECTION_ICONS[s]} {t(`security.sections.${s}`)}
              </span>
            ),
          }))}
        />
        <span className="grow" />
        {repoUrl && (
          <button
            type="button"
            className="icon-btn"
            title={t('security.openOnGitHub')}
            onClick={() => void openLink(`${repoUrl}/security`)}
          >
            <ExternalLink size={16} />
          </button>
        )}
        {(section !== 'sarif' || sarif) && (
          <button
            type="button"
            className="icon-btn"
            title={t('security.refresh')}
            onClick={refresh}
            disabled={busy}
          >
            {busy ? <Spinner /> : <RefreshCw size={16} />}
          </button>
        )}
      </div>

      {/* Barre de la section : seulement si elle a quelque chose à montrer. */}
      {(section === 'code' ||
        (section === 'dependabot' && !!branch) ||
        (section === 'sarif' && !!sarif) ||
        problems.length > 0) && (
        <div className="security-bar">
          {section === 'code' && (
            <Segmented<'branch' | 'pr' | 'default'>
              value={scope === 'pr' && !pull ? 'branch' : scope}
              onChange={(next) => useSecurity.getState().setScope(path, next)}
              options={[
                {
                  value: 'branch',
                  label: t('security.scope.branch'),
                  title: t('security.scope.branchHint', { branch: branch ?? 'HEAD' }),
                },
                ...(pull
                  ? [
                      {
                        value: 'pr' as const,
                        label: t('security.scope.pr', { number: pull.number }),
                        title: t('security.scope.prHint', { number: pull.number }),
                      },
                    ]
                  : []),
                {
                  value: 'default',
                  label: t('security.scope.default'),
                  title: t('security.scope.defaultHint'),
                },
              ]}
            />
          )}
          {comparing && (
            <Segmented<CompareFilter>
              value={compare}
              onChange={(next) => useSecurity.getState().setCompare(path, next)}
              options={(['all', 'introduced', 'fixed'] as const).map((c) => ({
                value: c,
                label:
                  c === 'all'
                    ? t('security.compare.all')
                    : t(`security.compare.${c}`, {
                        count: comparison
                          ? c === 'introduced'
                            ? comparison.introduced.size
                            : comparison.fixed.length
                          : [code, baseCode, fixedCode].some((l) => l?.error)
                            ? '–'
                            : '…',
                      }),
                title: t(`security.compare.${c}Hint`),
              }))}
            />
          )}
          {section === 'dependabot' && branch && (
            <Segmented<DependabotMode>
              value={mode}
              onChange={(next) => useSecurity.getState().setDependabotMode(path, next)}
              options={[
                {
                  value: 'alerts',
                  label: t('security.review.alerts'),
                  title: t('security.review.alertsHint'),
                },
                {
                  value: 'review',
                  label: t('security.review.changes'),
                  title: reviewKey
                    ? t('security.review.changesHint', { base: base!, head: branch })
                    : t('security.review.sameBranch'),
                },
              ]}
            />
          )}
          {section === 'sarif' && sarif && (
            <SarifFileBar
              path={path}
              file={sarif.file}
              artifact={sarif.artifact}
              tools={sarif.report?.tools.map((x) => x.name)}
            />
          )}
          <span className="grow" />
          {problems.length > 0 && (
            <>
              <SeverityCounts counts={counts} />
              <Segmented<ProblemGrouping>
                value={grouping}
                onChange={setGrouping}
                options={(['severity', 'rule', 'file'] as const).map((g) => ({
                  value: g,
                  label: t(`security.group.${g}`),
                }))}
              />
            </>
          )}
        </div>
      )}
      {reviewing && reviewData?.snapshotWarnings && (
        <div className="security-warning">
          <TriangleAlert size={14} /> {t('security.review.snapshots')}
        </div>
      )}

      {section === 'sarif' && !sarif ? (
        <SarifStart path={path} github={github} branch={branch} />
      ) : section !== 'sarif' && !github ? (
        <Empty icon={<ShieldAlert size={36} />} title={t('security.unsupported')} />
      ) : reviewing && !reviewKey ? (
        <Empty icon={<ShieldCheck size={36} />} title={t('security.review.sameBranch')} />
      ) : (
        <div className="security-body">
          <div className="security-list">
            <ListState
              path={path}
              section={section}
              reviewing={reviewing}
              loading={section === 'sarif' ? !!sarif?.loading : loading}
              hasData={problems.length > 0}
              error={section === 'sarif' ? sarif?.error : error}
              onRetry={refresh}
            >
              {problems.length === 0 ? (
                <Empty
                  icon={<ShieldCheck size={36} />}
                  title={
                    reviewing
                      ? t('security.empty.review')
                      : compare !== 'all'
                        ? t(`security.empty.${compare}`)
                        : t(`security.empty.${section}`)
                  }
                />
              ) : (
                <ProblemList groups={groups} selected={selected} onSelect={select} />
              )}
              {section !== 'sarif' && truncated && (
                <p className="security-truncated faint">{t('security.truncated')}</p>
              )}
            </ListState>
          </div>
          <div className="security-detail">
            {current ? (
              <ProblemDetail path={path} section={section} problem={current} />
            ) : (
              <Empty icon={<ShieldAlert size={32} />} title={t('security.pick')} />
            )}
          </div>
        </div>
      )}
    </div>
  );
}

/** Nombre de problèmes par sévérité (pastilles). */
function SeverityCounts({ counts }: { counts: Record<Severity, number> }) {
  const t = useT();
  return (
    <span className="security-counts">
      {SEVERITY_ORDER.filter((s) => counts[s] > 0).map((s) => (
        <span key={s} className={`sev-chip sev-${s}`} title={t(`security.severity.${s}`)}>
          {counts[s]}
        </span>
      ))}
    </span>
  );
}

/** Chargement, erreur expliquée, ou contenu de la liste. */
function ListState({
  path,
  section,
  reviewing,
  loading,
  hasData,
  error,
  onRetry,
  children,
}: {
  path: string;
  section: SecuritySection;
  reviewing: boolean;
  loading: boolean;
  hasData: boolean;
  error: unknown;
  onRetry: () => void;
  children: React.ReactNode;
}) {
  if (error)
    return (
      <SecurityError
        path={path}
        section={section}
        reviewing={reviewing}
        error={error}
        onRetry={onRetry}
      />
    );
  if (loading && !hasData)
    return (
      <div className="details-loading">
        <Spinner />
      </div>
    );
  return <>{children}</>;
}

/**
 * Refus de GitHub expliqué : GitHub Advanced Security inactif, portée manquante, droits
 * insuffisants, ou aucune analyse pour cette référence (code scanning) ; et quoi faire.
 */
function SecurityError({
  path,
  section,
  reviewing,
  error,
  onRetry,
}: {
  path: string;
  section: SecuritySection;
  reviewing: boolean;
  error: unknown;
  onRetry: () => void;
}) {
  const t = useT();
  const code = isEngineError(error) ? error.code : null;
  const noAnalysis = section === 'code' && code === 'providerNotFound';
  const noReview = reviewing && code === 'providerNotFound';
  const refused = code === 'forbidden' || code === 'missingScope' || code === 'ssoRequired';
  const accounts =
    refused || code === 'accountNotFound' || code === 'missingToken' || code === 'tokenRejected';
  return (
    <div className="security-error">
      <FileWarning size={30} />
      <div className="security-error-title">
        {noAnalysis
          ? t('security.errors.noAnalysis')
          : noReview
            ? t('security.review.unavailable')
            : refused
              ? t('security.errors.forbidden')
              : errorText(error)}
      </div>
      {noAnalysis && <p>{t('security.errors.noAnalysisHint')}</p>}
      {noReview && <p>{t('security.review.unavailableHint')}</p>}
      {refused && (
        <ul>
          <li>{t('security.errors.hintGhas')}</li>
          <li>{t('security.errors.hintScope')}</li>
          <li>{t('security.errors.hintRole')}</li>
        </ul>
      )}
      {refused && <p className="faint mono">{errorText(error)}</p>}
      <div className="row-gap">
        {accounts && (
          <button
            type="button"
            className="btn small"
            onClick={() => useUi.getState().open({ kind: 'accounts' })}
          >
            {t('security.errors.accounts')}
          </button>
        )}
        {section !== 'sarif' && (
          <button
            type="button"
            className="btn small"
            onClick={() => useSecurity.getState().setSection(path, 'sarif')}
          >
            {t('security.sarif.open')}
          </button>
        )}
        <button type="button" className="btn small ghost" onClick={onRetry}>
          {t('security.errors.retry')}
        </button>
      </div>
    </div>
  );
}

type Row = { kind: 'group'; group: ProblemGroup } | { kind: 'item'; problem: Problem };

/** Liste virtualisée : titres de groupe et problèmes. */
function ProblemList({
  groups,
  selected,
  onSelect,
}: {
  groups: ProblemGroup[];
  selected: string | null;
  onSelect: (key: string) => void;
}) {
  const t = useT();
  const scrollRef = useRef<HTMLDivElement>(null);
  const rows = useMemo<Row[]>(
    () =>
      groups.flatMap((group) => [
        { kind: 'group' as const, group },
        ...group.problems.map((problem) => ({ kind: 'item' as const, problem })),
      ]),
    [groups],
  );
  const virtualizer = useVirtualizer({
    count: rows.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: (i) => (rows[i].kind === 'group' ? GROUP_ROW : ITEM_ROW),
    overscan: 12,
  });
  return (
    <div className="security-scroll" ref={scrollRef}>
      <div style={{ height: virtualizer.getTotalSize(), position: 'relative' }}>
        {virtualizer.getVirtualItems().map((item) => {
          const row = rows[item.index];
          return (
            <div
              key={item.key}
              className="security-row-slot"
              style={{ height: item.size, transform: `translateY(${item.start}px)` }}
            >
              {row.kind === 'group' ? (
                <div className="security-group">
                  <span className={`sev-dot sev-${row.group.severity}`} />
                  <span className="security-group-label">
                    {SEVERITY_ORDER.includes(row.group.label as Severity)
                      ? t(`security.severity.${row.group.label as Severity}`)
                      : row.group.label || '—'}
                  </span>
                  <span className="faint">{row.group.problems.length}</span>
                </div>
              ) : (
                <ProblemRow
                  problem={row.problem}
                  selected={row.problem.key === selected}
                  onSelect={onSelect}
                />
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

/** Ligne d'un problème. Astuce React : `memo` + props stables, seule la ligne choisie change. */
const ProblemRow = memo(function ProblemRow({
  problem,
  selected,
  onSelect,
}: {
  problem: Problem;
  selected: boolean;
  onSelect: (key: string) => void;
}) {
  const t = useT();
  const where = problem.place
    ? `${problem.place.path}${problem.place.line ? `:${problem.place.line}` : ''}`
    : (problem.manifest ?? '');
  return (
    <button
      type="button"
      className={`security-item${selected ? ' selected' : ''}`}
      onClick={() => onSelect(problem.key)}
    >
      <span className={`sev-badge sev-${problem.severity}`}>
        {t(`security.severity.${problem.severity}`)}
      </span>
      <span className="security-item-text">
        <span className="security-item-title">{problem.title}</span>
        <span className="security-item-where faint mono">{where || problem.rule}</span>
      </span>
      {problem.status && <StatusTag status={problem.status} />}
    </button>
  );
});

/** Place du problème par rapport à la branche par défaut (introduite, corrigée…). */
function StatusTag({ status }: { status: NonNullable<Problem['status']> }) {
  const t = useT();
  return (
    <span className={`security-status status-${status}`} title={t(`security.status.${status}Hint`)}>
      {t(`security.status.${status}`)}
    </span>
  );
}

/** Détail d'un problème : règle, message, emplacement, chemin des données, aide. */
function ProblemDetail({
  path,
  section,
  problem,
}: {
  path: string;
  section: SecuritySection;
  problem: Problem;
}) {
  const t = useT();
  const sarif = useSecurity((s) => s.repos[path]?.sarif?.report ?? null);
  const detail = useSecurity((s) =>
    problem.number ? s.repos[path]?.details[problem.number] : null,
  );
  // Détail introuvable (alerte supprimée, accès refusé) : l'aide manque, sans attente.
  const [failed, setFailed] = useState<number | null>(null);
  // Code scanning : l'aide de la règle n'est que dans le détail d'une alerte (une requête).
  useEffect(() => {
    const number = problem.number;
    if (section !== 'code' || !number || detail) return;
    let alive = true;
    void useSecurity
      .getState()
      .loadDetail(path, number)
      .then((found) => {
        if (alive && !found) setFailed(number);
      });
    return () => {
      alive = false;
    };
  }, [path, section, problem.number, detail]);
  const helpLoading = section === 'code' && !detail && failed !== problem.number;

  const rule = section === 'sarif' ? sarif?.rules.find((r) => r.id === problem.rule) : null;
  const help =
    section === 'code'
      ? (detail?.rule.help ?? null)
      : (rule?.helpMarkdown ?? rule?.helpText ?? null);
  const description =
    section === 'code' ? (detail?.rule.fullDescription ?? null) : (rule?.fullDescription ?? null);

  return (
    <div className="security-detail-inner">
      <div className="security-detail-head">
        <span className={`sev-badge sev-${problem.severity}`}>
          {t(`security.severity.${problem.severity}`)}
        </span>
        <h3>{problem.title}</h3>
        {problem.status && <StatusTag status={problem.status} />}
        {problem.url && (
          <button
            type="button"
            className="btn small ghost"
            onClick={() => void openLink(problem.url!)}
          >
            <ExternalLink size={13} /> {t('security.openOnGitHub')}
          </button>
        )}
      </div>
      <div className="security-detail-rule faint">
        {t('security.detail.rule')} <span className="mono">{problem.rule}</span>
      </div>
      {problem.message && problem.advisories.length === 0 && (
        <p className="security-detail-message">{problem.message}</p>
      )}
      {problem.advisories.length > 0 && (
        <section>
          <h4>{t('security.review.advisories')}</h4>
          <ul className="security-advisories">
            {problem.advisories.map((a) => (
              <li key={a.id}>
                <span className={`sev-badge sev-${a.severity}`}>
                  {t(`security.severity.${a.severity}`)}
                </span>
                <span>
                  <button
                    type="button"
                    className="link-btn mono"
                    onClick={() => void openLink(a.url)}
                  >
                    {a.id}
                  </button>{' '}
                  {a.summary}
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}
      {problem.place && (
        <section>
          <h4>{t('security.detail.location')}</h4>
          <PlaceLink path={path} place={problem.place} />
        </section>
      )}
      {problem.manifest && (
        <section>
          <h4>{t('security.detail.manifest')}</h4>
          <span className="mono">{problem.manifest}</span>
        </section>
      )}
      {section === 'dependabot' && !problem.status && (
        <p className="faint">{t('security.detail.dependabotHint')}</p>
      )}
      {problem.status === 'added' && problem.advisories.length === 0 && (
        <p className="faint">{t('security.review.noAdvisory')}</p>
      )}
      {problem.status === 'removed' && <p className="faint">{t('security.review.removedHint')}</p>}
      {section === 'secrets' && <p className="faint">{t('security.detail.secretHint')}</p>}
      {problem.flows.map((steps, i) => (
        <section key={i}>
          <h4>
            <Waypoints size={13} /> {t('security.detail.flow')}{' '}
            <span className="faint">{t('security.detail.flowCount', { count: steps.length })}</span>
          </h4>
          <ol className="security-flow">
            {steps.map((step, n) => (
              <li key={n}>
                <PlaceLink path={path} place={step} />
                {step.message && <div className="faint">{step.message}</div>}
              </li>
            ))}
          </ol>
        </section>
      ))}
      {(section === 'code' || section === 'sarif') && (
        <section>
          <h4>{t('security.detail.help')}</h4>
          {description && <p>{description}</p>}
          {help ? (
            <Markdown
              className="security-help"
              source={help}
              rules={NO_RULES}
              onOpen={(href) => void openLink(href)}
            />
          ) : helpLoading ? (
            <p className="faint">{t('security.detail.loadingHelp')}</p>
          ) : (
            <p className="faint">{t('security.detail.noHelp')}</p>
          )}
        </section>
      )}
    </div>
  );
}

/** Emplacement cliquable : ouvre le fichier (blame) à la ligne, s'il est dans le dépôt. */
function PlaceLink({ path, place }: { path: string; place: ProblemPlace }) {
  const t = useT();
  const file = repoRelative(place.path, path);
  const label = place.line
    ? t('security.detail.openAt', { path: file ?? place.path, line: place.line })
    : (file ?? place.path);
  if (!file)
    return (
      <span className="mono faint">{t('security.detail.notInRepo', { path: place.path })}</span>
    );
  return (
    <button
      type="button"
      className="link-btn mono security-place"
      title={t('security.detail.openHint')}
      onClick={() =>
        useRepos.getState().setView(path, {
          kind: 'blame',
          file,
          rev: null,
          line: place.line ?? undefined,
        })
      }
    >
      {label}
    </button>
  );
}

/** Rapport SARIF ouvert : fichier ou artefact de la CI, ses outils, en changer. */
function SarifFileBar({
  path,
  file,
  artifact,
  tools,
}: {
  path: string;
  file: string;
  artifact: Artifact | null;
  tools?: string[];
}) {
  const t = useT();
  const name = artifact ? artifact.name : file.split(/[\\/]/).pop();
  return (
    <span className="security-sarif-file">
      {artifact && <Archive size={14} />}
      <span
        className="mono"
        title={artifact ? t('security.ci.artifactHint', { run: artifact.runId ?? '?' }) : file}
      >
        {name}
      </span>
      {tools && tools.length > 0 && (
        <span className="faint">
          {t('security.sarif.tools', { tools: [...new Set(tools)].join(', ') })}
        </span>
      )}
      <button type="button" className="btn small ghost" onClick={() => void pickSarif(path, t)}>
        <FolderOpen size={13} /> {t('security.sarif.change')}
      </button>
      <button
        type="button"
        className="icon-btn small"
        title={t('security.sarif.close')}
        onClick={() => useSecurity.getState().closeSarif(path)}
      >
        <X size={13} />
      </button>
    </span>
  );
}

async function pickSarif(path: string, t: ReturnType<typeof useT>) {
  const file = await backend.pickSarifFile(t('security.sarif.pickTitle'));
  if (file) await useSecurity.getState().openSarif(path, file);
}

/** Aucun rapport SARIF ouvert : explication, ouvrir un fichier, récents, artefacts de la CI. */
function SarifStart({
  path,
  github,
  branch,
}: {
  path: string;
  github: boolean;
  branch: string | null;
}) {
  const t = useT();
  const recent = useSecurity((s) => s.recentSarif[path]);
  const open = useCallback(
    (file: string) => void useSecurity.getState().openSarif(path, file),
    [path],
  );
  return (
    <div className="security-sarif-start">
      <FileWarning size={34} />
      <p>{t('security.sarif.lead')}</p>
      <button type="button" className="btn primary" onClick={() => void pickSarif(path, t)}>
        <FolderOpen size={15} /> {t('security.sarif.open')}
      </button>
      {recent && recent.length > 0 && (
        <div className="security-recent">
          <h4>{t('security.sarif.recent')}</h4>
          {recent.map((file) => (
            <div key={file} className="security-recent-row">
              <button
                type="button"
                className="link-btn mono"
                title={file}
                onClick={() => open(file)}
              >
                {file}
              </button>
              <button
                type="button"
                className="icon-btn small"
                title={t('security.sarif.forget')}
                onClick={() => useSecurity.getState().forgetSarif(path, file)}
              >
                <X size={13} />
              </button>
            </div>
          ))}
        </div>
      )}
      {github && branch && <CiArtifacts path={path} branch={branch} />}
    </div>
  );
}

/** Ressemble à un artefact d'analyse (montré en premier). */
const ANALYSIS_NAME = /sarif|codeql|scan|secur|analy|sonar|lint/i;

/**
 * Artefacts de GitHub Actions de la branche (une liste lue à l'ouverture, gardée quelques
 * minutes) : ceux qui ressemblent à une analyse d'abord ; ouvrir lit les SARIF de l'archive.
 */
function CiArtifacts({ path, branch }: { path: string; branch: string }) {
  const t = useT();
  const loaded = useSecurity((s) => s.repos[path]?.artifacts[branch]);
  useEffect(() => {
    void useSecurity.getState().loadArtifacts(path, branch);
  }, [path, branch]);
  const items = loaded?.data?.items;
  const sorted = useMemo(
    () =>
      [...(items ?? [])].sort(
        (a, b) => Number(ANALYSIS_NAME.test(b.name)) - Number(ANALYSIS_NAME.test(a.name)),
      ),
    [items],
  );
  return (
    <div className="security-recent security-ci">
      <h4>
        <Archive size={13} /> {t('security.ci.title', { branch })}
        <button
          type="button"
          className="icon-btn small"
          title={t('security.refresh')}
          disabled={!!loaded?.loading}
          onClick={() => void useSecurity.getState().loadArtifacts(path, branch, true)}
        >
          <RefreshCw size={12} className={loaded?.loading ? 'spinning' : undefined} />
        </button>
      </h4>
      {loaded?.error ? (
        <p className="faint">{errorText(loaded.error)}</p>
      ) : !loaded || (loaded.loading && !loaded.data) ? (
        <Spinner />
      ) : sorted.length === 0 ? (
        <p className="faint">{t('security.ci.none')}</p>
      ) : (
        sorted.map((a) => (
          <div key={a.id} className="security-recent-row">
            <button
              type="button"
              className="link-btn mono"
              title={t('security.ci.open')}
              onClick={() => void useSecurity.getState().openArtifact(path, a)}
            >
              {a.name}
            </button>
            <span className="faint">
              {[formatBytes(a.size), a.createdAt ? relativeTime(a.createdAt) : null]
                .filter(Boolean)
                .join(' · ')}
            </span>
          </div>
        ))
      )}
    </div>
  );
}
