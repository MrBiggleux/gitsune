import { ArrowUpFromLine } from 'lucide-react';
import { memo, useCallback, useEffect, useMemo, useState } from 'react';
import { useT } from '../../i18n';
import { git } from '../../lib/actions';
import { backend } from '../../lib/backend';
import {
  checkConventional,
  conventionRules,
  DEFAULT_MAX_SUMMARY,
  spellSkip,
  templateDraft,
  typeSuggestions,
  withType,
} from '../../lib/commitConvention';
import { coAuthorChoices, withCoAuthor } from '../../lib/coAuthors';
import { formatShortcut } from '../../lib/shortcuts';
import type { SpellLanguage } from '../../lib/spell/languages';
import type { HeadInfo, RepoState } from '../../lib/types';
import { useAiEnabled } from '../../store/assist';
import {
  commitCoAuthors,
  commitDrafts as drafts,
  useCommitPrefill,
} from '../../store/commitPrefill';
import { useHooks } from '../../store/hooks';
import { useLayout } from '../../store/layout';
import { useRepoSettings } from '../../store/repoSettings';
import { useSettings } from '../../store/settings';
import { notify } from '../../store/toasts';
import { SpellField, SpellLanguagesButton } from '../SpellField';
import { Kbd } from '../ui';
import { CommitAuthor, CommitCoAuthor, CommitTarget } from './CommitAuthor';
import { CommitAiButton, ReviewButton } from './CommitAiButton';
import { ConventionBar } from './CommitConvention';

/** Hooks que « Sans hooks » saute (post-commit s'exécute toujours, comme avec Git). */
const COMMIT_HOOKS = ['pre-commit', 'commit-msg'];

/**
 * Zone de commit : résumé, description, modifier le dernier commit, correcteur, boutons.
 * Astuce React : le texte tapé vit dans ce composant (`memo`, props simples) ; chaque frappe
 * ne redessine que lui, pas les listes de fichiers de `WorkingTree` autour.
 */
export const CommitBox = memo(function CommitBox({
  path,
  head,
  state,
  hasRemotes,
  staged,
  conflicted,
  messageRef,
}: {
  path: string;
  head: HeadInfo;
  state: RepoState;
  hasRemotes: boolean;
  /** Nombre de fichiers indexés et en conflit. */
  staged: number;
  conflicted: number;
  /** Description : sa hauteur est suivie par le séparateur au-dessus de la zone. */
  messageRef: (element: HTMLDivElement | null) => void;
}) {
  const t = useT();
  const [summary, setSummary] = useState(() => drafts.get(path)?.summary ?? '');
  const [body, setBody] = useState(() => drafts.get(path)?.body ?? '');
  const [amend, setAmend] = useState(false);
  const [busy, setBusy] = useState(false);
  // Hooks de commit présents : « Sans hooks » permet de les sauter (--no-verify).
  const [noVerify, setNoVerify] = useState(false);
  // Co-auteur IA (`Co-authored-by`), gardé par dépôt pendant la session.
  const [coAuthor, setCoAuthor] = useState(() => commitCoAuthors.get(path) ?? '');
  useEffect(() => {
    if (coAuthor) commitCoAuthors.set(path, coAuthor);
    else commitCoAuthors.delete(path);
  }, [path, coAuthor]);
  const customCoAuthors = useSettings((s) => s.aiCoAuthors);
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

  // Message proposé par un lien `gitsune://commit-message` (Baku…) : repris une fois, puis
  // retiré du store. Astuce React : même motif que le modèle ci-dessus, pendant le rendu.
  const prefill = useCommitPrefill((s) => s.messages[path]);
  const [seenPrefill, setSeenPrefill] = useState<string | undefined>(undefined);
  if (prefill !== seenPrefill) {
    setSeenPrefill(prefill);
    if (prefill !== undefined) {
      const [first, ...rest] = prefill.split('\n');
      setSummary(first.trim());
      setBody(rest.join('\n').trim());
      setAmend(false);
    }
  }
  useEffect(() => {
    if (prefill !== undefined) useCommitPrefill.getState().take(path);
  }, [path, prefill]);

  const messageHeight = useLayout((s) => s.sizes.wipMessage);

  // Langues propres au dépôt, enregistrées à son niveau (pas dans les règles héritées).
  // Astuce React : `useCallback` garde la même fonction d'un rendu à l'autre ; le bouton
  // des langues (`memo`) ne se redessine donc pas à chaque lettre tapée.
  const saveLanguages = useCallback(
    (spellLanguages: SpellLanguage[]) => {
      const own = useRepoSettings.getState().infos[path]?.settings;
      if (own)
        void useRepoSettings
          .getState()
          .save(path, { ...own, spellLanguages })
          .catch((error: unknown) => notify.error(t('repoSettings.saveFailed'), error, { path }));
    },
    [path, t],
  );

  const toggleAmend = async (on: boolean) => {
    setAmend(on);
    if (on && !summary.trim()) {
      const message = await backend.headMessage(path).catch(() => '');
      const [first, ...rest] = message.split('\n');
      setSummary(first);
      setBody(rest.join('\n').trim());
    }
  };

  const typed = body.trim() ? `${summary.trim()}\n\n${body.trim()}` : summary.trim();
  const coAuthorChoice = useMemo(
    () => coAuthorChoices(customCoAuthors).find((c) => c.id === coAuthor),
    [customCoAuthors, coAuthor],
  );
  const message = coAuthorChoice && typed ? withCoAuthor(typed, coAuthorChoice) : typed;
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
    (staged > 0 || amend) &&
    conflicted === 0 &&
    !busy;

  const commit = async (push: boolean) => {
    if (!canCommit) return;
    setBusy(true);
    // Après le commit (ou après « Continuer sans hooks » si un hook l'a refusé) : zone
    // vidée, puis push pour « Commit et push » (forcé après un amend).
    const wasAmend = amend;
    const done = async () => {
      setSummary(template?.summary ?? '');
      setBody(template?.body ?? '');
      setAmend(false);
      drafts.delete(path);
      if (push) await git.push(path, wasAmend);
    };
    const id = await git.commit(path, message, amend, commitHooks && noVerify, done);
    setBusy(false);
    if (id) await done();
  };

  return (
    <div
      className="commit-box"
      onKeyDown={(e) => e.key === 'Enter' && (e.ctrlKey || e.metaKey) && void commit(false)}
    >
      <div className="commit-who">
        <CommitAuthor path={path} />
        <CommitCoAuthor value={coAuthor} onChange={setCoAuthor} />
      </div>
      <CommitTarget head={head} path={path} />
      <div className={`commit-summary-field${aiEnabled ? ' with-ai' : ''}`}>
        <SpellField
          className="input"
          placeholder={t(
            state === 'merge'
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
          staged={staged}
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
            disabled={head.unborn}
            onChange={(e) => void toggleAmend(e.target.checked)}
          />
          {t('repo.wip.amend')}
        </label>
        <SpellLanguagesButton own={ownLanguages} onOwnChange={saveLanguages} />
        <ReviewButton path={path} staged={staged} />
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
        {hasRemotes && (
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
            : staged
              ? t('repo.wip.commitCount', { count: staged })
              : t('repo.wip.commit')}
          <Kbd>{formatShortcut({ mod: true, key: 'Enter' }, t)}</Kbd>
        </button>
      </div>
    </div>
  );
});
