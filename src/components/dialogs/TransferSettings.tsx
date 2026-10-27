import { AnimatePresence, motion } from 'motion/react';
import {
  ArrowRight,
  CircleAlert,
  ShieldAlert,
  Download,
  FileUp,
  FolderGit2,
  KeyRound,
  Layers,
  Palette,
  Upload,
  UserRound,
  Webhook,
  X,
} from 'lucide-react';
import { useMemo, useState, type ReactNode } from 'react';
import { useLocale, useT } from '../../i18n';
import { backend } from '../../lib/backend';
import {
  defaultMappings,
  exportFileName,
  parseSettingsFile,
  remapFile,
  runnableItems,
  sectionCounts,
  sectionsOf,
  TRANSFER_SECTIONS,
  TransferError,
  type MachineSetting,
  type MissingRepo,
  type PathMapping,
  type RunnableItem,
  type SettingsFile,
  type TransferSection,
} from '../../lib/settingsTransfer';
import {
  applySettings,
  cloneMissing,
  collectSettings,
  currentPlatform,
  type ImportReport,
} from '../../lib/settingsTransferIO';
import { notify } from '../../store/toasts';
import { FolderInput } from './SimpleDialogs';

const ICONS: Record<TransferSection, ReactNode> = {
  preferences: <Palette size={16} />,
  accounts: <UserRound size={16} />,
  workspace: <FolderGit2 size={16} />,
  repoSettings: <Layers size={16} />,
  hooks: <Webhook size={16} />,
};

/** Fichier lu, en attente de confirmation : parties choisies et dossiers à faire correspondre. */
interface Pending {
  name: string;
  file: SettingsFile;
  sections: TransferSection[];
  mappings: PathMapping[];
  /** Éléments exécutables vérifiés (case cochée). */
  reviewed: boolean;
}

const toggle = (list: TransferSection[], section: TransferSection) =>
  list.includes(section) ? list.filter((s) => s !== section) : [...list, section];

/** Parties à cocher (export : toutes ; import : celles du fichier, avec leur nombre). */
function Parts({
  available,
  selected,
  counts,
  onToggle,
}: {
  available: readonly TransferSection[];
  selected: TransferSection[];
  counts?: Partial<Record<TransferSection, number>>;
  onToggle: (section: TransferSection) => void;
}) {
  const t = useT();
  return (
    <div className="transfer-parts">
      {available.map((section) => (
        <label
          key={section}
          className={`transfer-part${selected.includes(section) ? ' selected' : ''}`}
        >
          <input
            type="checkbox"
            checked={selected.includes(section)}
            onChange={() => onToggle(section)}
          />
          <span className="transfer-part-icon">{ICONS[section]}</span>
          <span className="transfer-part-text">
            <span className="transfer-part-title">
              {t(`transfer.parts.${section}.title`)}
              {counts?.[section] !== undefined && (
                <span className="badge">
                  {t(`transfer.counts.${section}`, { count: counts[section] })}
                </span>
              )}
            </span>
            <span className="desc">{t(`transfer.parts.${section}.desc`)}</span>
          </span>
        </label>
      ))}
    </div>
  );
}

/**
 * Ce que l'import ferait exécuter (hooks, sources, programmes) : affiché en clair avant
 * l'import, qui attend une confirmation explicite. Un script se déplie pour être lu.
 */
function RunnableList({
  items,
  reviewed,
  onReviewed,
}: {
  items: RunnableItem[];
  reviewed: boolean;
  onReviewed: (reviewed: boolean) => void;
}) {
  const t = useT();
  return (
    <div className="transfer-runnable">
      <h4>
        <ShieldAlert size={15} /> {t('transfer.runnable.title')}
      </h4>
      <p className="muted section-desc">{t('transfer.runnable.desc')}</p>
      <ul>
        {items.map((item, i) => (
          <li key={`${item.kind}-${item.name}-${i}`}>
            <span className="transfer-runnable-kind">{t(`transfer.runnable.${item.kind}`)}</span>
            {item.name && <span className="transfer-runnable-name ellipsis">{item.name}</span>}
            {item.kind === 'hook' ? (
              <details>
                <summary className="faint">{t('transfer.runnable.showScript')}</summary>
                <pre className="mono">{item.detail}</pre>
              </details>
            ) : (
              <span className="mono ellipsis faint" title={item.detail}>
                {item.detail}
              </span>
            )}
          </li>
        ))}
      </ul>
      <label className="check">
        <input type="checkbox" checked={reviewed} onChange={(e) => onReviewed(e.target.checked)} />
        {t('transfer.runnable.confirm')}
      </label>
    </div>
  );
}

/**
 * Réglages › Transfert : exporter les réglages dans un fichier, et les importer sur une autre
 * machine (chemins réécrits, dépôts absents reclonés). Aucun secret ne voyage.
 */
export function TransferSettings({ onAccounts }: { onAccounts: () => void }) {
  const t = useT();
  const locale = useLocale();
  const [toExport, setToExport] = useState<TransferSection[]>([...TRANSFER_SECTIONS]);
  const [busy, setBusy] = useState<'export' | 'read' | 'import' | 'clone' | null>(null);
  const [pending, setPending] = useState<Pending | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [report, setReport] = useState<{ file: SettingsFile; report: ImportReport } | null>(null);
  const [toClone, setToClone] = useState<Set<string>>(new Set());
  // Éléments exécutables des parties cochées (chemins déjà réécrits).
  const runnable = useMemo(
    () =>
      pending
        ? runnableItems(remapFile(pending.file, pending.mappings), currentPlatform()).filter((i) =>
            pending.sections.includes(i.section),
          )
        : [],
    [pending],
  );

  const exportNow = async () => {
    setBusy('export');
    try {
      const file = await collectSettings(toExport);
      const saved = await backend.saveSettingsFile(
        JSON.stringify(file, null, 2),
        exportFileName(),
        t('transfer.exportDialog'),
      );
      if (saved) notify.success(t('transfer.exported'), saved);
    } catch (e) {
      notify.error(t('transfer.exportFailed'), e);
    } finally {
      setBusy(null);
    }
  };

  const choose = async () => {
    setError(null);
    setBusy('read');
    try {
      const picked = await backend.openSettingsFile(t('transfer.importDialog'));
      if (!picked) return;
      const file = parseSettingsFile(picked.content);
      const home = await backend.homeDir();
      setReport(null);
      setPending({
        name: picked.path,
        file,
        sections: sectionsOf(file),
        mappings: defaultMappings(file, home, currentPlatform()),
        reviewed: false,
      });
    } catch (e) {
      setPending(null);
      setError(
        e instanceof TransferError
          ? t(`transfer.${e.code}`)
          : `${t('transfer.readFailed')} : ${String(e)}`,
      );
    } finally {
      setBusy(null);
    }
  };

  const importNow = async () => {
    if (!pending) return;
    setBusy('import');
    try {
      const file = remapFile(pending.file, pending.mappings);
      const result = await applySettings(file, pending.sections);
      setReport({ file, report: result });
      setToClone(new Set(result.missing.map((r) => r.path)));
      setPending(null);
      notify.success(t('transfer.imported'));
    } finally {
      setBusy(null);
    }
  };

  const cloneNow = async (repos: MissingRepo[]) => {
    if (!report) return;
    setBusy('clone');
    try {
      const cloned = await cloneMissing(report.file, repos);
      if (cloned.length) notify.success(t('transfer.report.cloned', { count: cloned.length }));
      const done = new Set(cloned);
      setReport(
        (r) =>
          r && {
            ...r,
            report: { ...r.report, missing: r.report.missing.filter((m) => !done.has(m.path)) },
          },
      );
    } finally {
      setBusy(null);
    }
  };

  const setMapping = (index: number, to: string) =>
    setPending(
      (p) => p && { ...p, mappings: p.mappings.map((m, i) => (i === index ? { ...m, to } : m)) },
    );

  return (
    <div className="settings-section transfer">
      <p className="muted section-desc">{t('transfer.lead')}</p>
      <p className="transfer-note">
        <KeyRound size={14} /> {t('transfer.secrets')}
      </p>

      <h3>{t('transfer.exportTitle')}</h3>
      <p className="muted section-desc">{t('transfer.exportDesc')}</p>
      <Parts
        available={TRANSFER_SECTIONS}
        selected={toExport}
        onToggle={(s) => setToExport((list) => toggle(list, s))}
      />
      <div className="transfer-actions">
        <button
          type="button"
          className="btn primary"
          disabled={!toExport.length || busy !== null}
          onClick={() => void exportNow()}
        >
          <Download size={15} />{' '}
          {busy === 'export' ? t('transfer.exporting') : t('transfer.export')}
        </button>
      </div>

      <h3>{t('transfer.importTitle')}</h3>
      <p className="muted section-desc">{t('transfer.importDesc')}</p>
      <div className="transfer-actions">
        <button
          type="button"
          className="btn"
          disabled={busy !== null}
          onClick={() => void choose()}
        >
          <FileUp size={15} /> {t('transfer.choose')}
        </button>
        {error && (
          <span className="transfer-error">
            <CircleAlert size={14} /> {error}
          </span>
        )}
      </div>

      <AnimatePresence initial={false}>
        {pending && (
          <motion.div
            key="pending"
            className="transfer-preview"
            initial={{ opacity: 0, y: -6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -6 }}
            transition={{ duration: 0.18 }}
          >
            <div className="transfer-preview-head">
              <div className="transfer-file">
                <span className="mono ellipsis" title={pending.name}>
                  {pending.name}
                </span>
                <span className="faint">
                  {t('transfer.origin', {
                    date: new Intl.DateTimeFormat(locale, {
                      dateStyle: 'medium',
                      timeStyle: 'short',
                    }).format(pending.file.exportedAt),
                    platform: t(`transfer.platforms.${pending.file.platform}`),
                    version: pending.file.appVersion,
                  })}
                </span>
              </div>
              <button
                type="button"
                className="icon-btn"
                title={t('transfer.cancel')}
                onClick={() => setPending(null)}
              >
                <X size={15} />
              </button>
            </div>
            <Parts
              available={sectionsOf(pending.file)}
              selected={pending.sections}
              counts={sectionCounts(pending.file)}
              onToggle={(s) => setPending((p) => p && { ...p, sections: toggle(p.sections, s) })}
            />
            {pending.mappings.length > 0 && (
              <>
                <h4>{t('transfer.folders')}</h4>
                <p className="muted section-desc">{t('transfer.foldersDesc')}</p>
                <div className="transfer-mappings">
                  {pending.mappings.map((m, i) => (
                    <div key={m.from} className="transfer-mapping">
                      <span className="mono ellipsis transfer-from" title={m.from}>
                        {i === 0 && pending.file.home === m.from && (
                          <span className="transfer-home">{t('transfer.home')}</span>
                        )}
                        {m.from}
                      </span>
                      <ArrowRight size={14} className="faint" />
                      <FolderInput
                        value={m.to}
                        onChange={(to) => setMapping(i, to)}
                        title={m.from}
                      />
                    </div>
                  ))}
                </div>
              </>
            )}
            {runnable.length > 0 && (
              <RunnableList
                items={runnable}
                reviewed={pending.reviewed}
                onReviewed={(reviewed) => setPending((p) => p && { ...p, reviewed })}
              />
            )}
            <div className="transfer-actions end">
              <button type="button" className="btn ghost" onClick={() => setPending(null)}>
                {t('transfer.cancel')}
              </button>
              <button
                type="button"
                className="btn primary"
                disabled={
                  !pending.sections.length ||
                  busy !== null ||
                  (runnable.length > 0 && !pending.reviewed)
                }
                onClick={() => void importNow()}
              >
                <Upload size={15} />
                {busy === 'import' ? t('transfer.importing') : t('transfer.importAction')}
              </button>
            </div>
          </motion.div>
        )}
        {report && (
          <motion.div
            key="report"
            className="transfer-preview transfer-report"
            initial={{ opacity: 0, y: -6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -6 }}
            transition={{ duration: 0.18 }}
          >
            <ImportSummary
              report={report.report}
              onAccounts={onAccounts}
              onClose={() => setReport(null)}
            />
            {report.file.workspace && (
              <MissingRepos
                missing={report.report.missing}
                selected={toClone}
                onToggle={(path) =>
                  setToClone((s) => {
                    const next = new Set(s);
                    if (!next.delete(path)) next.add(path);
                    return next;
                  })
                }
                busy={busy === 'clone'}
                onClone={() =>
                  void cloneNow(report.report.missing.filter((m) => toClone.has(m.path)))
                }
              />
            )}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

function ImportSummary({
  report,
  onAccounts,
  onClose,
}: {
  report: ImportReport;
  onAccounts: () => void;
  onClose: () => void;
}) {
  const t = useT();
  const lines = [
    report.accountsKept > 0 && t('transfer.report.accountsKept', { count: report.accountsKept }),
    report.repoSettingsApplied > 0 &&
      t('transfer.report.repoSettings', { count: report.repoSettingsApplied }),
    report.sourcesAdded > 0 && t('transfer.report.sources', { count: report.sourcesAdded }),
    report.hooksWritten > 0 && t('transfer.report.hooks', { count: report.hooksWritten }),
    report.skippedSettings.length > 0 &&
      t('transfer.report.skipped', {
        items: report.skippedSettings
          .map((key) => t(`transfer.report.skippedItems.${key as MachineSetting}`))
          .join(', '),
      }),
  ].filter((line): line is string => !!line);
  return (
    <>
      <div className="transfer-preview-head">
        <h4>{t('transfer.report.title')}</h4>
        <button type="button" className="icon-btn" title={t('transfer.cancel')} onClick={onClose}>
          <X size={15} />
        </button>
      </div>
      {report.accountsAdded.length > 0 && (
        <div className="transfer-note action">
          <KeyRound size={14} />
          <span>
            {t('transfer.report.accountsAdded', { count: report.accountsAdded.length })}{' '}
            <span className="faint">{report.accountsAdded.join(', ')}</span>
          </span>
          <button type="button" className="btn small" onClick={onAccounts}>
            {t('transfer.report.openAccounts')}
          </button>
        </div>
      )}
      {lines.length > 0 && (
        <ul className="transfer-lines">
          {lines.map((line) => (
            <li key={line}>{line}</li>
          ))}
        </ul>
      )}
      {report.errors.length > 0 && (
        <div className="transfer-errors">
          <div className="transfer-error">
            <CircleAlert size={14} /> {t('transfer.report.errors')}
          </div>
          <ul className="transfer-lines">
            {report.errors.map((e, i) => (
              <li key={i}>
                {t(`transfer.parts.${e.section}.title`)} : {e.message}
              </li>
            ))}
          </ul>
        </div>
      )}
    </>
  );
}

function MissingRepos({
  missing,
  selected,
  onToggle,
  busy,
  onClone,
}: {
  missing: MissingRepo[];
  selected: Set<string>;
  onToggle: (path: string) => void;
  busy: boolean;
  onClone: () => void;
}) {
  const t = useT();
  if (!missing.length) return <p className="muted">{t('transfer.report.allPresent')}</p>;
  const count = missing.filter((m) => selected.has(m.path)).length;
  return (
    <>
      <h4>{t('transfer.report.missingTitle')}</h4>
      <p className="muted section-desc">{t('transfer.report.missingDesc')}</p>
      <div className="transfer-missing">
        {missing.map((repo) => (
          <label key={repo.path} className="transfer-repo">
            <input
              type="checkbox"
              checked={selected.has(repo.path)}
              onChange={() => onToggle(repo.path)}
            />
            <span className="transfer-repo-text">
              <span className="mono ellipsis" title={repo.path}>
                {repo.path}
              </span>
              <span className="faint mono ellipsis" title={repo.url}>
                {repo.url}
                {repo.branch ? ` · ${repo.branch}` : ''}
              </span>
            </span>
          </label>
        ))}
      </div>
      <div className="transfer-actions end">
        <button type="button" className="btn primary" disabled={!count || busy} onClick={onClone}>
          <Download size={15} />
          {busy ? t('transfer.report.cloning') : t('transfer.report.clone', { count })}
        </button>
      </div>
    </>
  );
}
