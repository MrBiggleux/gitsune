import {
  ArrowUpFromLine,
  ChevronsDown,
  ChevronsUp,
  Copy,
  FileDiff,
  FileText,
  FolderOpen,
  Minus,
  Plus,
  Swords,
  Undo2,
} from 'lucide-react';
import { openInSystem } from '../../lib/open';
import { historyMenuItems } from './historyMenu';
import { memo, useEffect, useMemo, useState } from 'react';
import { useT } from '../../i18n';
import { git } from '../../lib/actions';
import { backend } from '../../lib/backend';
import type { DirNode } from '../../lib/fileTree';
import type { FileChange } from '../../lib/types';
import { useHeight } from '../../hooks/useHeight';
import { PANELS, useLayout } from '../../store/layout';
import { useHooks } from '../../store/hooks';
import { useRepos } from '../../store/repos';
import { notify } from '../../store/toasts';
import { openMenu } from '../Menu';
import { ignoreMenuEntry } from './ignoreMenu';
import { Splitter } from '../Splitter';
import { SpellField, SpellLanguagesButton } from '../SpellField';
import { Kbd } from '../ui';
import { FileList, FileViewToggle, type TreeControls } from './FileList';
import { CommitAuthor, CommitTarget } from './CommitAuthor';
import { formatShortcut } from '../../lib/shortcuts';
import {
  checkConventional,
  conventionRules,
  DEFAULT_MAX_SUMMARY,
  spellSkip,
  templateDraft,
  typeSuggestions,
  withType,
} from '../../lib/commitConvention';
import type { SpellLanguage } from '../../lib/spell/languages';
import { useRepoSettings } from '../../store/repoSettings';
import { ConventionBar } from './CommitConvention';
import { CommitAiButton, ReviewButton } from './CommitAiButton';
import { useAiEnabled } from '../../store/assist';

/** Brouillons de message de commit, par dépôt (gardés en changeant d'onglet). */
const drafts = new Map<string, { summary: string; body: string }>();

/** Hooks que « Sans hooks » saute (post-commit s'exécute toujours, comme avec Git). */
const COMMIT_HOOKS = ['pre-commit', 'commit-msg'];

/**
 * Modifications en cours : fichiers non indexés et indexés (boutons au survol, tout
 * indexer…), conflits, et zone de commit (résumé, description, modifier le dernier commit).
 */
export const WorkingTree = memo(function WorkingTree({ path }: { path: string }) {
  const t = useT();
  // Astuce React : un sélecteur par champ utilisé ; avec `useRepo(path)` (tout le dépôt),
  // chaque page d'historique chargée re-rendait la liste des fichiers et le message.
  const status = useRepos((s) => s.repos[path]?.status);
  const info = useRepos((s) => s.repos[path]?.info);
  const view = useRepos((s) => s.repos[path]?.view);
  const [summary, setSummary] = useState(() => drafts.get(path)?.summary ?? '');
  const [body, setBody] = useState(() => drafts.get(path)?.body ?? '');
  const [amend, setAmend] = useState(false);
  const [busy, setBusy] = useState(false);
  // Hooks de commit présents : « Sans hooks » permet de les sauter (--no-verify).
  const [noVerify, setNoVerify] = useState(false);
  const commitHooks = useHooks(
    (s) =>
      s.infos[path]?.installed.some((h) => h.enabled && COMMIT_HOOKS.includes(h.name)) ?? false,
  );
  // Paramètres du dépôt › Messages : convention, longueur conseillée, modèle, langues (ce qui
  // s'applique : dépôt, espace de travail ou règles communes).
  const repoSettings = useRepoSettings((s) => s.infos[path]?.effective);
  const templateText = useRepoSettings((s) => s.infos[path]?.templateText ?? null);
  const rules = useMemo(() => conventionRules(repoSettings), [repoSettings]);
  const template = useMemo(() => templateDraft(templateText), [templateText]);
  const ownLanguages = repoSettings?.spellLanguages.length
    ? (repoSettings.spellLanguages as SpellLanguage[])
    : undefined;
  const maxSummary = repoSettings?.maxSummary ?? DEFAULT_MAX_SUMMARY;
  const aiEnabled = useAiEnabled();
  // Modèle de message (`commit.template`) : prérempli quand la zone est vide. Astuce React :
  // on compare au modèle déjà vu pendant le rendu plutôt que dans un effet (pas de rendu
  // intermédiaire avec une zone vide).
  const [seenTemplate, setSeenTemplate] = useState<string | null>(null);
  if (template && templateText !== seenTemplate) {
    setSeenTemplate(templateText);
    if (!summary && !body) {
      setSummary(template.summary);
      setBody(template.body);
    }
  }

  useEffect(() => {
    drafts.set(path, { summary, body });
  }, [path, summary, body]);

  // Partage Unstaged / Staged : hauteur choisie pour Unstaged, bornée à la place réelle.
  const unstagedHeight = useLayout((s) => s.sizes.wipUnstaged);
  const [unstagedRef, unstagedShown] = useHeight<HTMLDivElement>();
  const [stagedRef, stagedShown] = useHeight<HTMLDivElement>();
  const messageHeight = useLayout((s) => s.sizes.wipMessage);
  const [messageRef, messageShown] = useHeight<HTMLDivElement>();

  if (!status || !info) return null;

  const selected = view?.kind === 'diff' && view.target.kind === 'workdir' ? view.target : null;
  const open = (file: FileChange, staged: boolean) => {
    // Dossier non suivi d'un bloc : pas de diff (il en listerait tout le contenu).
    if (file.directory) {
      notify.flash(t('repo.wip.untrackedDirHint', { dir: `${file.path}/` }));
      return;
    }
    useRepos
      .getState()
      .setView(path, { kind: 'diff', target: { kind: 'workdir', path: file.path, staged } });
  };

  const toggleAmend = async (on: boolean) => {
    setAmend(on);
    if (on && !summary.trim()) {
      const message = await backend.headMessage(path).catch(() => '');
      const [first, ...rest] = message.split('\n');
      setSummary(first);
      setBody(rest.join('\n').trim());
    }
  };

  const message = body.trim() ? `${summary.trim()}\n\n${body.trim()}` : summary.trim();
  // Convention : un conseil, qui ne bloque que si le dépôt le demande.
  const issue = rules ? checkConventional(summary, rules) : null;
  const blocked = !!issue && !!repoSettings?.blockNonConforming;
  // Modèle laissé tel quel : comme Git, pas de commit (« vous n'avez pas modifié le message »).
  const untouched =
    !!template && summary.trim() === template.summary.trim() && body.trim() === template.body;
  const canCommit =
    !!summary.trim() &&
    !untouched &&
    !blocked &&
    (status.staged.length > 0 || amend) &&
    status.conflicted.length === 0 &&
    !busy;

  const commit = async (push: boolean) => {
    if (!canCommit) return;
    setBusy(true);
    const id = await git.commit(path, message, amend, commitHooks && noVerify);
    setBusy(false);
    if (!id) return;
    setSummary(template?.summary ?? '');
    setBody(template?.body ?? '');
    setAmend(false);
    drafts.delete(path);
    if (push) await git.push(path, amend);
  };

  const copyPath = (text: string) => {
    void navigator.clipboard.writeText(text);
    notify.flash(t('repo.menus.copied'));
  };

  const fileMenu = (staged: boolean) => (e: React.MouseEvent, file: FileChange) =>
    openMenu(e, [
      !file.directory && {
        label: t('repo.menus.showDiff'),
        icon: <FileDiff size={15} />,
        onClick: () => open(file, staged),
      },
      staged
        ? {
            label: t('repo.wip.unstage'),
            icon: <Minus size={15} />,
            onClick: () => void git.unstage(path, [file.path]),
          }
        : {
            label: t('repo.wip.stage'),
            icon: <Plus size={15} />,
            onClick: () => void git.stage(path, [file.path]),
          },
      !staged && {
        label: t('repo.wip.discardChanges'),
        icon: <Undo2 size={15} />,
        danger: true,
        onClick: () => git.discard(path, [file.path]),
      },
      '-',
      ...(file.directory ? [] : historyMenuItems(path, file.path, null, file.status === 'deleted')),
      !file.directory && '-',
      file.status !== 'deleted' &&
        ignoreMenuEntry(path, file.directory ? { dir: file.path, files: [file] } : { file }),
      file.status !== 'deleted' && '-',
      {
        label: t('repo.wip.copyPath'),
        icon: <Copy size={15} />,
        onClick: () => copyPath(file.path),
      },
      {
        label: t('repo.menus.copyName'),
        onClick: () => copyPath(file.path.split('/').pop() ?? file.path),
      },
      file.status !== 'deleted' && {
        label: t('repo.wip.openFile'),
        icon: <FileText size={15} />,
        onClick: () => void openInSystem(`${path}/${file.path}`),
      },
      {
        label: t('repo.menus.openFolder'),
        icon: <FolderOpen size={15} />,
        onClick: () => void openInSystem(`${path}/${file.path.split('/').slice(0, -1).join('/')}`),
      },
    ]);

  /** Menu d'un dossier (arborescence) : indexer, désindexer ou abandonner tout le dossier. */
  const dirMenu = (staged: boolean) => (e: React.MouseEvent, dir: DirNode, tree: TreeControls) => {
    const files = dir.files.map((f) => f.path);
    openMenu(e, [
      `#${dir.path}`,
      staged
        ? {
            label: t('repo.menus.unstageFolder'),
            icon: <Minus size={15} />,
            onClick: () => void git.unstage(path, files),
          }
        : {
            label: t('repo.menus.stageFolder'),
            icon: <Plus size={15} />,
            onClick: () => void git.stage(path, files),
          },
      !staged && {
        label: t('repo.menus.discardFolder'),
        icon: <Undo2 size={15} />,
        danger: true,
        onClick: () => git.discard(path, files),
      },
      '-',
      ignoreMenuEntry(path, { dir: dir.path, files: dir.files }),
      '-',
      {
        label: t('repo.menus.copyPath'),
        icon: <Copy size={15} />,
        onClick: () => copyPath(dir.path),
      },
      {
        label: t('repo.menus.openFolder'),
        icon: <FolderOpen size={15} />,
        onClick: () => void openInSystem(`${path}/${dir.path}`),
      },
      '-',
      { label: t('repo.menus.expandAll'), onClick: tree.expandAll },
      { label: t('repo.menus.collapseAll'), onClick: tree.collapseAll },
    ]);
  };

  return (
    <div className="wip-panel">
      {status.conflicted.length > 0 && (
        <div className="wip-section conflicts">
          <div className="wip-section-head">
            <Swords size={14} />
            <span className="grow">
              {t('repo.wip.conflicted', { count: status.conflicted.length })}
            </span>
            <button
              type="button"
              className="btn small primary"
              onClick={() => useRepos.getState().setView(path, { kind: 'conflicts', file: null })}
            >
              {t('repo.wip.resolve')}
            </button>
          </div>
          <FileList
            files={status.conflicted}
            onOpen={(file) =>
              useRepos.getState().setView(path, { kind: 'conflicts', file: file.path })
            }
          />
        </div>
      )}

      <div className="wip-section unstaged" ref={unstagedRef} style={{ flexBasis: unstagedHeight }}>
        <div className="wip-section-head">
          <span className="grow">
            {t('repo.wip.unstaged')} <span className="faint">{status.unstaged.length}</span>
          </span>
          <FileViewToggle />
          {status.unstaged.length > 0 && (
            <>
              <button
                type="button"
                className="btn small ghost"
                title={t('repo.wip.discardAll')}
                onClick={() =>
                  git.discard(
                    path,
                    status.unstaged.map((f) => f.path),
                  )
                }
              >
                <Undo2 size={13} />
              </button>
              <button
                type="button"
                className="btn small"
                onClick={() =>
                  void git.stage(
                    path,
                    status.unstaged.map((f) => f.path),
                  )
                }
              >
                <ChevronsDown size={14} /> {t('repo.wip.stageAll')}
              </button>
            </>
          )}
        </div>
        <div className="wip-files">
          <FileList
            files={status.unstaged}
            selected={selected && !selected.staged ? selected.path : null}
            onOpen={(f) => open(f, false)}
            onContextMenu={fileMenu(false)}
            onDirContextMenu={dirMenu(false)}
            dirActions={(d) => (
              <button
                type="button"
                className="icon-btn small"
                title={t('repo.menus.stageFolder')}
                onClick={() =>
                  void git.stage(
                    path,
                    d.files.map((f) => f.path),
                  )
                }
              >
                <Plus size={14} />
              </button>
            )}
            actions={(f) => (
              <>
                <button
                  type="button"
                  className="icon-btn small"
                  title={t('repo.wip.discard')}
                  onClick={() => git.discard(path, [f.path])}
                >
                  <Undo2 size={13} />
                </button>
                <button
                  type="button"
                  className="icon-btn small"
                  title={t('repo.wip.stage')}
                  onClick={() => void git.stage(path, [f.path])}
                >
                  <Plus size={14} />
                </button>
              </>
            )}
          />
          {!status.unstaged.length && <div className="wip-empty">{t('repo.wip.noUnstaged')}</div>}
        </div>
      </div>

      <Splitter
        panel="wipUnstaged"
        edge="end"
        orientation="horizontal"
        current={unstagedShown || undefined}
        max={stagedShown ? unstagedShown + stagedShown - PANELS.wipUnstaged.min : undefined}
      />
      <div className="wip-section staged" ref={stagedRef}>
        <div className="wip-section-head">
          <span className="grow">
            {t('repo.wip.staged')} <span className="faint">{status.staged.length}</span>
          </span>
          {status.staged.length > 0 && (
            <button
              type="button"
              className="btn small"
              onClick={() =>
                void git.unstage(
                  path,
                  status.staged.map((f) => f.path),
                )
              }
            >
              <ChevronsUp size={14} /> {t('repo.wip.unstageAll')}
            </button>
          )}
        </div>
        <div className="wip-files">
          <FileList
            files={status.staged}
            selected={selected?.staged ? selected.path : null}
            onOpen={(f) => open(f, true)}
            onContextMenu={fileMenu(true)}
            onDirContextMenu={dirMenu(true)}
            dirActions={(d) => (
              <button
                type="button"
                className="icon-btn small"
                title={t('repo.menus.unstageFolder')}
                onClick={() =>
                  void git.unstage(
                    path,
                    d.files.map((f) => f.path),
                  )
                }
              >
                <Minus size={14} />
              </button>
            )}
            actions={(f) => (
              <button
                type="button"
                className="icon-btn small"
                title={t('repo.wip.unstage')}
                onClick={() => void git.unstage(path, [f.path])}
              >
                <Minus size={14} />
              </button>
            )}
          />
          {!status.staged.length && <div className="wip-empty">{t('repo.wip.noStaged')}</div>}
        </div>
      </div>

      <Splitter
        panel="wipMessage"
        edge="start"
        orientation="horizontal"
        current={messageShown || undefined}
        // La description prend sur « Staged », jusqu'à sa hauteur minimale (comme le séparateur
        // du dessus) : le glissement suit la souris ; plus de place en remontant celui-ci.
        max={
          messageShown && stagedShown
            ? messageShown + Math.max(0, stagedShown - PANELS.wipUnstaged.min)
            : undefined
        }
      />
      <div
        className="commit-box"
        onKeyDown={(e) => e.key === 'Enter' && (e.ctrlKey || e.metaKey) && void commit(false)}
      >
        <CommitAuthor path={path} />
        <CommitTarget head={info.head} path={path} />
        <div className={`commit-summary-field${aiEnabled ? ' with-ai' : ''}`}>
          <SpellField
            className="input"
            placeholder={t(
              info.state === 'merge'
                ? 'repo.wip.mergeMessage'
                : rules
                  ? 'repoSettings.convention.placeholder'
                  : 'repo.wip.summary',
            )}
            value={summary}
            onChange={setSummary}
            languages={ownLanguages}
            ignoreBefore={spellSkip(summary, rules)}
            onKeyDown={(e) => {
              // Tab : le premier type proposé (saisie d'un type sans « : »).
              if (e.key !== 'Tab' || e.shiftKey || !rules || !summary.trim()) return;
              const [first] = typeSuggestions(summary, rules.types);
              if (!first) return;
              e.preventDefault();
              setSummary(withType(summary, first));
            }}
          />
          <span
            className={`commit-count${summary.length > maxSummary ? ' over' : ''}`}
            title={t('repoSettings.convention.maxSummary', { count: maxSummary })}
          >
            {summary.length}
          </span>
          <CommitAiButton
            path={path}
            staged={status.staged.length}
            hasText={!!(summary.trim() || body.trim()) && !untouched}
            rules={rules}
            maxSummary={maxSummary}
            onMessage={(nextSummary, nextBody) => {
              setSummary(nextSummary);
              setBody(nextBody);
            }}
          />
        </div>
        {rules && (
          <ConventionBar
            summary={summary}
            rules={rules}
            issue={issue}
            blocking={blocked}
            onChange={setSummary}
          />
        )}
        {/* Hauteur réglée par le séparateur au-dessus de la zone, pas par le champ. */}
        <div className="commit-description" ref={messageRef} style={{ flexBasis: messageHeight }}>
          <SpellField
            multiline
            className="textarea"
            rows={1}
            placeholder={template?.hint || t('repo.wip.description')}
            value={body}
            onChange={setBody}
            languages={ownLanguages}
          />
        </div>
        <div className="commit-actions">
          <label className="check" title={t('repo.wip.amendTitle')}>
            <input
              type="checkbox"
              checked={amend}
              disabled={info.head.unborn}
              onChange={(e) => void toggleAmend(e.target.checked)}
            />
            {t('repo.wip.amend')}
          </label>
          <SpellLanguagesButton
            own={ownLanguages}
            onOwnChange={(spellLanguages) => {
              // Enregistré au niveau du dépôt (pas dans les règles héritées).
              const own = useRepoSettings.getState().infos[path]?.settings;
              if (own)
                void useRepoSettings
                  .getState()
                  .save(path, { ...own, spellLanguages })
                  .catch((error: unknown) =>
                    notify.error(t('repoSettings.saveFailed'), error, { path }),
                  );
            }}
          />
          <ReviewButton path={path} staged={status.staged.length} />
          {commitHooks && (
            <label className="check" title={t('hooks.skipHint')}>
              <input
                type="checkbox"
                checked={noVerify}
                onChange={(e) => setNoVerify(e.target.checked)}
              />
              {t('hooks.skip')}
            </label>
          )}
          <span className="grow" />
          {info.remotes.length > 0 && (
            <button
              type="button"
              className="btn small ghost"
              disabled={!canCommit}
              title={t('repo.wip.commitAndPush')}
              onClick={() => void commit(true)}
            >
              <ArrowUpFromLine size={14} />
            </button>
          )}
          <button
            type="button"
            className="btn primary"
            disabled={!canCommit}
            onClick={() => void commit(false)}
            title={formatShortcut({ mod: true, key: 'Enter' }, t)}
          >
            {amend
              ? t('repo.wip.amendButton')
              : status.staged.length
                ? t('repo.wip.commitCount', { count: status.staged.length })
                : t('repo.wip.commit')}
            <Kbd>{formatShortcut({ mod: true, key: 'Enter' }, t)}</Kbd>
          </button>
        </div>
      </div>
    </div>
  );
});
