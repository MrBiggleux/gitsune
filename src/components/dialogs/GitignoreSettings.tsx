import { ChevronDown, RotateCcw, Save } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useT } from '../../i18n';
import { backend } from '../../lib/backend';
import { IGNORE_TEMPLATES } from '../../lib/gitignore';
import type { IgnoreTarget } from '../../lib/types';
import { useRepos } from '../../store/repos';
import { attempt, notify } from '../../store/toasts';
import { openMenuBelow } from '../Menu';
import { Segmented, Spinner } from '../ui';
import { IgnorePreviewList, useIgnorePreview } from './IgnorePreview';

const FILE: Record<IgnoreTarget, string> = {
  gitignore: '.gitignore',
  exclude: '.git/info/exclude',
};

/**
 * Paramètres du dépôt : édition de .gitignore (ou de l'exclusion locale), enregistrée sur
 * le disque sans commit, avec l'aperçu de ce que les règles ignorent.
 */
export function GitignoreSettings({ path }: { path: string }) {
  const t = useT();
  const [target, setTarget] = useState<IgnoreTarget>('gitignore');
  // Contenu lu et brouillon, par fichier : changer de fichier ne perd pas le brouillon.
  const [files, setFiles] = useState<
    Partial<Record<IgnoreTarget, { saved: string; draft: string }>>
  >({});
  const [saving, setSaving] = useState(false);
  const current = files[target];
  const draft = current?.draft ?? '';
  const dirty = !!current && current.draft !== current.saved;
  const preview = useIgnorePreview(path, draft);

  useEffect(() => {
    if (files[target]) return;
    let alive = true;
    backend
      .readIgnore(path, target)
      .then((text) => alive && setFiles((f) => ({ ...f, [target]: { saved: text, draft: text } })))
      .catch((e) => {
        notify.error(t('gitignore.settings.loadFailed', { file: FILE[target] }), e);
        if (alive) setFiles((f) => ({ ...f, [target]: { saved: '', draft: '' } }));
      });
    return () => {
      alive = false;
    };
  }, [path, target, files, t]);

  const setDraft = (text: string) =>
    setFiles((f) => ({ ...f, [target]: { saved: f[target]?.saved ?? '', draft: text } }));

  const save = async () => {
    setSaving(true);
    // `attempt` renvoie `undefined` en cas d'échec : l'action renvoie donc `true` au succès
    // (une action sans résultat renverrait aussi `undefined`).
    const ok = await attempt(t('gitignore.failed', { file: FILE[target] }), async () => {
      await backend.writeIgnore(path, target, draft);
      return true;
    });
    setSaving(false);
    if (!ok) return;
    setFiles((f) => ({ ...f, [target]: { saved: draft, draft } }));
    notify.success(t('gitignore.settings.saved', { file: FILE[target] }));
    await useRepos.getState().refresh(path);
  };

  const addTemplate = (anchor: HTMLElement) =>
    openMenuBelow(
      anchor,
      IGNORE_TEMPLATES.map((tpl) => ({
        label: tpl.label,
        onClick: () => {
          const base = draft && !draft.endsWith('\n') ? `${draft}\n` : draft;
          setDraft(`${base}${base.trim() ? '\n' : ''}# ${tpl.label}\n${tpl.rules}`);
          notify.info(t('gitignore.settings.templateAdded', { name: tpl.label }));
        },
      })),
    );

  return (
    <div className="gitignore-settings">
      <p className="faint gitignore-desc">{t('gitignore.settings.desc')}</p>
      <div className="gitignore-toolbar">
        <Segmented<IgnoreTarget>
          value={target}
          onChange={setTarget}
          options={(['gitignore', 'exclude'] as const).map((value) => ({
            value,
            label: t(`gitignore.targets.${value}`),
            title: t(`gitignore.targetHints.${value}`),
          }))}
        />
        <button
          type="button"
          className="btn small ghost"
          onClick={(e) => addTemplate(e.currentTarget)}
        >
          {t('gitignore.settings.templates')} <ChevronDown size={13} />
        </button>
        <span className="grow" />
        <button
          type="button"
          className="btn small ghost"
          disabled={!dirty || saving}
          onClick={() => setDraft(current?.saved ?? '')}
          title={t('gitignore.settings.revert')}
        >
          <RotateCcw size={13} />
        </button>
        <button
          type="button"
          className="btn small primary"
          disabled={!dirty || saving}
          onClick={() => void save()}
        >
          {saving ? <Spinner size={12} /> : <Save size={13} />}
          {t('gitignore.settings.save')}
          {dirty && (
            <span
              className="dirty-dot"
              title={t('gitignore.settings.unsaved')}
              aria-label={t('gitignore.settings.unsaved')}
            />
          )}
        </button>
      </div>
      {current ? (
        <RulesEditor
          value={draft}
          onChange={setDraft}
          onSave={() => dirty && void save()}
          lines={t('gitignore.settings.lines', { count: draft ? draft.split('\n').length : 0 })}
        />
      ) : (
        <div className="gitignore-loading">
          <Spinner size={16} />
        </div>
      )}
      <IgnorePreviewList {...preview} />
    </div>
  );
}

/**
 * Zone de texte avec numéros de ligne. Astuce React : la colonne des numéros suit le
 * défilement de la zone de texte via une ref (aucun rendu à chaque défilement).
 */
export function RulesEditor({
  value,
  onChange,
  onSave,
  lines,
  label = '.gitignore',
}: {
  value: string;
  onChange: (value: string) => void;
  onSave: () => void;
  lines: string;
  label?: string;
}) {
  const gutter = useRef<HTMLDivElement>(null);
  const count = Math.max(1, value.split('\n').length);
  return (
    <div className="ignore-editor">
      <div className="ignore-gutter mono" ref={gutter} aria-hidden>
        {Array.from({ length: count }, (_, i) => (
          <div key={i}>{i + 1}</div>
        ))}
      </div>
      <textarea
        className="ignore-text mono"
        value={value}
        spellCheck={false}
        wrap="off"
        onChange={(e) => onChange(e.target.value)}
        onScroll={(e) => {
          if (gutter.current) gutter.current.scrollTop = e.currentTarget.scrollTop;
        }}
        onKeyDown={(e) => {
          if (e.key === 's' && (e.ctrlKey || e.metaKey)) {
            e.preventDefault();
            onSave();
          }
        }}
        aria-label={label}
      />
      <span className="ignore-lines faint">{lines}</span>
    </div>
  );
}
