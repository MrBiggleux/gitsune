import { useVirtualizer } from '@tanstack/react-virtual';
import {
  ExternalLink,
  FileWarning,
  FolderOpen,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Waypoints,
  X,
} from 'lucide-react';
import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useT } from '../../i18n';
import { isEngineError } from '../../i18n/errors';
import { backend } from '../../lib/backend';
import { openLink } from '../../lib/openLink';
import {
  countBySeverity,
  fromCodeScanning,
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
import type { Severity } from '../../lib/types';
import { useRepo, useRepos } from '../../store/repos';
import { useSecurity, type SecuritySection } from '../../store/security';
import { errorText } from '../../store/toasts';
import { useUi } from '../../store/ui';
import { Markdown } from '../Markdown';
import { Empty, Segmented, Spinner } from '../ui';

const NO_RULES: never[] = [];
/** Hauteurs des lignes de la liste (titre d'un groupe, problème). */
const GROUP_ROW = 30;
const ITEM_ROW = 48;

/**
 * Vue Sécurité d'un dépôt : alertes GitHub Advanced Security (code scanning de la branche,
 * de sa pull request ou de la branche par défaut, Dependabot, secret scanning) et résultats
 * d'un fichier SARIF, dans une même liste (par sévérité, règle ou fichier) et un même détail
 * (aide de la règle, chemin des données, ouverture du fichier à la bonne ligne). Chargée à la
 * demande ; rien n'est lu chez GitHub avant son ouverture.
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
  const [grouping, setGrouping] = useState<ProblemGrouping>('severity');
  const [selected, setSelected] = useState<string | null>(null);

  // Chargement de la section affichée (gardée quelques minutes : revenir ne relit pas).
  useEffect(() => {
    const store = useSecurity.getState();
    if (!github || section === 'sarif') return;
    if (section === 'code') void store.loadCode(path, reference);
    else void store.loadAlerts(path, section);
  }, [path, github, section, reference]);

  const code = section === 'code' ? state?.code[reference ?? ''] : undefined;
  const alerts =
    section === 'dependabot' ? state?.dependabot : section === 'secrets' ? state?.secrets : null;
  const loaded = code ?? alerts ?? null;
  const sarif = state?.sarif ?? null;

  // Astuce React : `useMemo` ne recalcule la liste que si les données changent, pas à
  // chaque sélection d'un problème.
  const codeData = code?.data;
  const alertData = alerts?.data;
  const report = sarif?.report;
  const problems = useMemo<Problem[]>(() => {
    if (section === 'sarif') return report ? fromSarif(report) : [];
    if (section === 'code') return codeData?.items.map(fromCodeScanning) ?? [];
    return alertData?.items.map(fromSecurityAlert) ?? [];
  }, [section, codeData, alertData, report]);
  const groups = useMemo(() => groupProblems(problems, grouping), [problems, grouping]);
  const counts = useMemo(() => countBySeverity(problems), [problems]);
  const current = problems.find((p) => p.key === selected) ?? null;

  const refresh = () => {
    const store = useSecurity.getState();
    if (section === 'code') void store.loadCode(path, reference, true);
    else if (section === 'sarif') {
      if (sarif) void store.openSarif(path, sarif.file);
    } else void store.loadAlerts(path, section, true);
  };
  const repoUrl = repo?.info?.remotes.find((r) => r.hosted?.provider === 'github')?.hosted?.webUrl;
  const sections: SecuritySection[] = github
    ? ['code', 'dependabot', 'secrets', 'sarif']
    : ['sarif'];

  return (
    <div className="security">
      <header className="security-header">
        <h2>
          <ShieldAlert size={17} /> {t('security.title')}
        </h2>
        <Segmented<SecuritySection>
          value={section}
          onChange={(next) => {
            setSelected(null);
            useSecurity.getState().setSection(path, next);
          }}
          options={sections.map((s) => ({ value: s, label: t(`security.sections.${s}`) }))}
        />
        <span className="grow" />
        {(section !== 'sarif' || sarif) && (
          <button
            type="button"
            className="icon-btn"
            title={t('security.refresh')}
            onClick={refresh}
            disabled={!!loaded?.loading || !!sarif?.loading}
          >
            <RefreshCw size={16} className={loaded?.loading ? 'spinning' : undefined} />
          </button>
        )}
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
      </header>

      <div className="security-bar">
        {section === 'code' && (
          <Segmented<'branch' | 'pr' | 'default'>
            value={scope === 'pr' && !pull ? 'branch' : scope}
            onChange={(next) => {
              setSelected(null);
              useSecurity.getState().setScope(path, next);
            }}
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
        {section === 'sarif' && sarif && (
          <SarifFileBar
            path={path}
            file={sarif.file}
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

      {section === 'sarif' && !sarif ? (
        <SarifStart path={path} />
      ) : section !== 'sarif' && !github ? (
        <Empty icon={<ShieldAlert size={36} />} title={t('security.unsupported')} />
      ) : (
        <div className="security-body">
          <div className="security-list">
            <ListState
              path={path}
              section={section}
              loading={section === 'sarif' ? !!sarif?.loading : !loaded || loaded.loading}
              hasData={
                problems.length > 0 || !!(section === 'sarif' ? sarif?.report : loaded?.data)
              }
              error={section === 'sarif' ? sarif?.error : loaded?.error}
              onRetry={refresh}
            >
              {problems.length === 0 ? (
                <Empty icon={<ShieldCheck size={36} />} title={t(`security.empty.${section}`)} />
              ) : (
                <ProblemList groups={groups} selected={selected} onSelect={setSelected} />
              )}
              {section !== 'sarif' && loaded?.data?.truncated && (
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
  loading,
  hasData,
  error,
  onRetry,
  children,
}: {
  path: string;
  section: SecuritySection;
  loading: boolean;
  hasData: boolean;
  error: unknown;
  onRetry: () => void;
  children: React.ReactNode;
}) {
  if (error) return <SecurityError path={path} section={section} error={error} onRetry={onRetry} />;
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
  error,
  onRetry,
}: {
  path: string;
  section: SecuritySection;
  error: unknown;
  onRetry: () => void;
}) {
  const t = useT();
  const code = isEngineError(error) ? error.code : null;
  const noAnalysis = section === 'code' && code === 'providerNotFound';
  const refused = code === 'forbidden' || code === 'missingScope' || code === 'ssoRequired';
  const accounts =
    refused || code === 'accountNotFound' || code === 'missingToken' || code === 'tokenRejected';
  return (
    <div className="security-error">
      <FileWarning size={30} />
      <div className="security-error-title">
        {noAnalysis
          ? t('security.errors.noAnalysis')
          : refused
            ? t('security.errors.forbidden')
            : errorText(error)}
      </div>
      {noAnalysis && <p>{t('security.errors.noAnalysisHint')}</p>}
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
    </button>
  );
});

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
      {problem.message && <p className="security-detail-message">{problem.message}</p>}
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
      {section === 'dependabot' && <p className="faint">{t('security.detail.dependabotHint')}</p>}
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

/** Fichier SARIF ouvert : son nom, ses outils, en changer. */
function SarifFileBar({ path, file, tools }: { path: string; file: string; tools?: string[] }) {
  const t = useT();
  const name = file.split(/[\\/]/).pop();
  return (
    <span className="security-sarif-file">
      <span className="mono" title={file}>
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
    </span>
  );
}

async function pickSarif(path: string, t: ReturnType<typeof useT>) {
  const file = await backend.pickSarifFile(t('security.sarif.pickTitle'));
  if (file) await useSecurity.getState().openSarif(path, file);
}

/** Aucun fichier SARIF ouvert : explication, ouvrir un fichier, fichiers récents. */
function SarifStart({ path }: { path: string }) {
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
    </div>
  );
}
