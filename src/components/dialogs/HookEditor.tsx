import { ArrowLeft, Lock, Save } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { useT, type MessageKey, type Translate } from '../../i18n';
import { backend } from '../../lib/backend';
import { hookCompletions, type HookCompletionTexts } from '../../lib/hookCompletions';
import { hookTemplate, KNOWN_HOOKS, RUN_BY_GITSUNE, scriptLanguage } from '../../lib/hooks';
import { shortcutText } from '../../lib/shortcuts';
import type { GlobalHooksInfo } from '../../lib/types';
import { attempt, notify } from '../../store/toasts';
import { confirm } from '../../store/ui';
import { CodeEditor } from '../CodeEditor';
import { Select, type SelectItem } from '../Select';
import { Spinner } from '../ui';

/** Texte d'aide sur les paramètres d'un hook (`hooks.params.*`). */
const paramsOf = (name: string, t: Translate) =>
  t(RUN_BY_GITSUNE.has(name) ? (`hooks.params.${name}` as MessageKey) : 'hooks.params.other');

/** Textes des propositions d'auto-complétion, dans la langue de l'interface. */
const completionTexts = (name: string, t: Translate): HookCompletionTexts => ({
  params: paramsOf(name, t),
  snippets: {
    if: t('hooks.editor.snippets.if'),
    ifElse: t('hooks.editor.snippets.ifElse'),
    for: t('hooks.editor.snippets.for'),
    while: t('hooks.editor.snippets.while'),
    case: t('hooks.editor.snippets.case'),
    function: t('hooks.editor.snippets.function'),
    stagedFiles: t('hooks.editor.snippets.stagedFiles'),
    readInput: t('hooks.editor.snippets.readInput'),
    fail: t('hooks.editor.snippets.fail'),
  },
  variables: {
    gitDir: t('hooks.editor.variables.gitDir'),
    indexFile: t('hooks.editor.variables.indexFile'),
    status: t('hooks.editor.variables.status'),
    count: t('hooks.editor.variables.count'),
    all: t('hooks.editor.variables.all'),
    script: t('hooks.editor.variables.script'),
  },
});

/**
 * Éditeur d'un hook du dossier global (Réglages → Hooks) : un hook existant (`hook`), ou
 * un nouveau (`hook` nul), dont on choisit le nom parmi les hooks de Git, prérempli d'un
 * modèle. Chargé à la demande (CodeMirror est lourd).
 */
export function HookEditor({
  hook,
  existing,
  readOnly,
  onSaved,
  onClose,
}: {
  hook: string | null;
  /** Hooks déjà présents dans le dossier (un nouveau hook ne peut pas les reprendre). */
  existing: string[];
  readOnly: boolean;
  /** Après un enregistrement : nouvel état du dossier (l'éditeur reste ouvert). */
  onSaved: (info: GlobalHooksInfo) => void;
  /** Retour à la liste. */
  onClose: () => void;
}) {
  const t = useT();
  const [name, setName] = useState(
    () =>
      hook ??
      [...RUN_BY_GITSUNE, ...KNOWN_HOOKS].find((h) => !existing.includes(h)) ??
      'pre-commit',
  );
  // Nouveau hook : son nom se choisit jusqu'au premier enregistrement.
  const [isNew, setIsNew] = useState(!hook);
  // `original` : contenu sur le disque (ou modèle d'un nouveau hook), pour savoir s'il
  // reste des modifications à enregistrer.
  const [original, setOriginal] = useState<string | null>(() =>
    hook ? null : hookTemplate(name, paramsOf(name, t)),
  );
  const [text, setText] = useState(original ?? '');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!hook) return;
    let current = true;
    void backend.readGlobalHook(hook).then(
      (content) => {
        if (!current) return;
        setOriginal(content);
        setText(content);
      },
      (e: unknown) => {
        if (!current) return;
        void attempt(t('hooks.failed'), () => Promise.reject(e));
        onClose();
      },
    );
    return () => {
      current = false;
    };
    // Lu une fois par hook ouvert.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hook]);

  const language = scriptLanguage(text);
  const completions = useMemo(
    () => (language === 'shell' ? hookCompletions(name, completionTexts(name, t)) : undefined),
    [language, name, t],
  );
  const dirty = original !== null && text !== original;

  // Nouveau hook : changer de nom remplace le modèle tant qu'il n'a pas été modifié.
  const rename = (next: string) => {
    const template = hookTemplate(next, paramsOf(next, t));
    if (!dirty) setText(template);
    setOriginal(dirty ? original : template);
    setName(next);
  };

  const names = useMemo((): SelectItem<string>[] => {
    const option = (h: string) => ({
      value: h,
      label: h,
      disabled: existing.includes(h),
      hint: existing.includes(h) ? t('hooks.editor.exists') : undefined,
    });
    return [
      `#${t('hooks.editor.runByGitsune')}`,
      ...KNOWN_HOOKS.filter((h) => RUN_BY_GITSUNE.has(h)).map(option),
      `#${t('hooks.editor.others')}`,
      ...KNOWN_HOOKS.filter((h) => !RUN_BY_GITSUNE.has(h)).map(option),
    ];
  }, [existing, t]);

  const save = async () => {
    if (readOnly || saving) return;
    setSaving(true);
    const info = await attempt(t('hooks.failed'), () => backend.writeGlobalHook(name, text));
    setSaving(false);
    if (!info) return;
    notify.info(t('hooks.editor.saved'), t('hooks.editor.executable'));
    setOriginal(text);
    setIsNew(false);
    onSaved(info);
  };

  const leave = () => {
    if (!dirty || readOnly) return onClose();
    confirm({
      title: t('hooks.editor.discardTitle'),
      message: t('hooks.editor.discardMessage', { name }),
      confirm: t('hooks.editor.discard'),
      danger: true,
      onConfirm: onClose,
    });
  };

  return (
    <div className="hook-editor">
      <div className="hook-editor-head">
        <button
          type="button"
          className="icon-btn small"
          title={t('hooks.editor.back')}
          aria-label={t('hooks.editor.back')}
          onClick={leave}
        >
          <ArrowLeft size={15} />
        </button>
        {!isNew ? (
          <span className="mono hook-editor-name">{name}</span>
        ) : (
          <Select
            value={name}
            options={names}
            onChange={rename}
            aria-label={t('hooks.editor.name')}
          />
        )}
        <span className="grow" />
        {readOnly ? (
          <span className="badge">
            <Lock size={11} /> {t('hooks.editor.readOnlyBadge')}
          </span>
        ) : (
          <button
            type="button"
            className="btn small primary"
            disabled={saving || original === null || (!isNew && !dirty)}
            title={shortcutText('editorSave', t)}
            onClick={() => void save()}
          >
            {saving ? <Spinner size={13} /> : <Save size={14} />} {t('hooks.editor.save')}
          </button>
        )}
      </div>
      <p className="faint hook-editor-params">{paramsOf(name, t)}</p>
      {readOnly && <p className="faint">{t('hooks.editor.readOnly')}</p>}
      <div className="hook-editor-body">
        {original === null ? (
          <div className="details-loading">
            <Spinner /> {t('hooks.editor.loading')}
          </div>
        ) : (
          <CodeEditor
            value={text}
            onChange={setText}
            language={language}
            completions={completions}
            readOnly={readOnly}
            onSave={() => void save()}
            aria-label={t('hooks.editor.label', { name })}
          />
        )}
      </div>
      {!readOnly && (
        <p className="faint hooks-hint">
          {t('hooks.editor.keys', {
            complete: shortcutText('editorComplete', t),
            save: shortcutText('editorSave', t),
          })}
        </p>
      )}
    </div>
  );
}
