import {
  ChevronDown,
  ChevronRight,
  RotateCcw,
  Save,
  Search,
  TriangleAlert,
  WrapText,
} from 'lucide-react';
import { memo, useEffect, useMemo, useState } from 'react';
import { t as tr, useT } from '../../i18n';
import { backend } from '../../lib/backend';
import {
  ATTRIBUTE_TEMPLATES,
  attrKind,
  attrText,
  normalizingRules,
  parseAttributes,
  resolveAttributes,
  type Attr,
  type AttrRule,
} from '../../lib/gitattributes';
import type { AttributesPreview, AttributesRuleMatch, AttributesTarget } from '../../lib/types';
import { useRepos } from '../../store/repos';
import { attempt, notify } from '../../store/toasts';
import { confirm } from '../../store/ui';
import { openMenuBelow } from '../Menu';
import { PathLabel } from '../repo/FileList';
import { Segmented, Spinner } from '../ui';
import { RulesEditor, RulesSplit } from './GitignoreSettings';

const FILE: Record<AttributesTarget, string> = {
  gitattributes: '.gitattributes',
  info: '.git/info/attributes',
};

/**
 * Paramètres du dépôt : édition de .gitattributes (ou du fichier local), enregistrée sur
 * le disque sans commit ; problèmes du brouillon, fichiers suivis concernés par chaque
 * règle, attributs d'un chemin testé, et renormalisation après un changement des fins de
 * ligne.
 */
export function GitattributesSettings({
  path,
  onDirtyChange,
}: {
  path: string;
  onDirtyChange?: (dirty: boolean) => void;
}) {
  const t = useT();
  const [target, setTarget] = useState<AttributesTarget>('gitattributes');
  // Contenu lu et brouillon, par fichier : changer de fichier ne perd pas le brouillon.
  const [files, setFiles] = useState<
    Partial<Record<AttributesTarget, { saved: string; draft: string }>>
  >({});
  const [saving, setSaving] = useState(false);
  const [probe, setProbe] = useState('');
  // Règles de fins de ligne changées par le dernier enregistrement : proposer de renormaliser.
  const [eolChanged, setEolChanged] = useState(false);
  const current = files[target];
  const draft = current?.draft ?? '';
  const dirty = !!current && current.draft !== current.saved;
  const anyDirty = Object.values(files).some((f) => f && f.draft !== f.saved);
  // Astuce React : un calcul dérivé coûteux en `useMemo`, refait seulement si le texte change.
  const parsed = useMemo(() => parseAttributes(draft), [draft]);
  const { preview, loading } = useAttributesPreview(path, draft, probe);

  useEffect(() => {
    onDirtyChange?.(anyDirty);
  }, [anyDirty, onDirtyChange]);

  useEffect(() => {
    if (files[target]) return;
    let alive = true;
    backend
      .readAttributes(path, target)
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
    if (!current) return;
    setSaving(true);
    const ok = await attempt(t('gitignore.failed', { file: FILE[target] }), async () => {
      await backend.writeAttributes(path, target, draft);
      return true;
    });
    setSaving(false);
    if (!ok) return;
    if (normalizingRules(current.saved) !== normalizingRules(draft)) setEolChanged(true);
    setFiles((f) => ({ ...f, [target]: { saved: draft, draft } }));
    notify.success(t('gitignore.settings.saved', { file: FILE[target] }));
    await useRepos.getState().refresh(path);
  };

  const renormalize = () =>
    confirm({
      title: t('gitattributes.renormalize.title'),
      message: t('gitattributes.renormalize.message'),
      confirm: t('gitattributes.renormalize.confirm'),
      onConfirm: async () => {
        const count = await attempt(t('gitattributes.renormalize.failed'), () =>
          backend.renormalize(path),
        );
        if (count === undefined) return;
        setEolChanged(false);
        if (count) notify.success(t('gitattributes.renormalize.done', { count }));
        else notify.info(t('gitattributes.renormalize.nothing'));
        await useRepos.getState().refresh(path);
      },
    });

  const addTemplate = (anchor: HTMLElement) =>
    openMenuBelow(
      anchor,
      ATTRIBUTE_TEMPLATES.map((tpl) => ({
        label: t(`gitattributes.templates.${tpl.id}`),
        onClick: () => {
          const base = draft && !draft.endsWith('\n') ? `${draft}\n` : draft;
          const name = t(`gitattributes.templates.${tpl.id}`);
          setDraft(`${base}${base.trim() ? '\n' : ''}# ${name}\n${tpl.rules}`);
          notify.info(t('gitignore.settings.templateAdded', { name }));
        },
      })),
    );

  /** Remplace le motif d'une ligne (correction proposée pour un problème). */
  const fixLine = (line: number, pattern: string) => {
    const lines = draft.split('\n');
    const rule = parsed.rules.find((r) => r.line === line);
    if (!rule) return;
    lines[line - 1] = lines[line - 1].replace(rule.pattern, pattern);
    setDraft(lines.join('\n'));
  };

  return (
    <div className="gitignore-settings settings-fill">
      <p className="faint gitignore-desc">{t('gitattributes.desc')}</p>
      <div className="gitignore-toolbar">
        <Segmented<AttributesTarget>
          value={target}
          onChange={setTarget}
          options={(['gitattributes', 'info'] as const).map((value) => ({
            value,
            label: FILE[value],
            title: t(`gitattributes.targetHints.${value}`),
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
          onClick={renormalize}
          title={t('gitattributes.renormalize.hint')}
        >
          <WrapText size={13} />
          {t('gitattributes.renormalize.action')}
        </button>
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
      {eolChanged && (
        <div className="attr-banner">
          <WrapText size={15} />
          <span>{t('gitattributes.renormalize.banner')}</span>
          <span className="grow" />
          <button type="button" className="btn small primary" onClick={renormalize}>
            {t('gitattributes.renormalize.action')}
          </button>
          <button type="button" className="btn small ghost" onClick={() => setEolChanged(false)}>
            {t('gitattributes.renormalize.later')}
          </button>
        </div>
      )}
      <RulesSplit
        editor={
          current ? (
            <RulesEditor
              value={draft}
              onChange={setDraft}
              onSave={() => dirty && void save()}
              lines={t('gitignore.settings.lines', { count: draft ? draft.split('\n').length : 0 })}
              label={FILE[target]}
            />
          ) : (
            <div className="gitignore-loading">
              <Spinner size={16} />
            </div>
          )
        }
      >
        {parsed.problems.length > 0 && (
          <ul className="attr-problems">
            {parsed.problems.map((p) => (
              <li key={p.line}>
                <TriangleAlert size={13} />
                <span className="mono faint">{t('gitattributes.line', { line: p.line })}</span>
                <span>{t(`gitattributes.problems.${p.kind}`)}</span>
                {p.fix && (
                  <button
                    type="button"
                    className="btn small ghost"
                    onClick={() => fixLine(p.line, p.fix!)}
                  >
                    {t('gitattributes.problems.fix', { pattern: p.fix })}
                  </button>
                )}
              </li>
            ))}
          </ul>
        )}
        <ProbePanel
          probe={probe}
          onProbe={setProbe}
          resolved={preview && probe.trim() ? resolveAttributes(parsed, preview.probe) : null}
          loading={loading}
        />
        <RulesPreview rules={parsed.rules} preview={preview} loading={loading} />
      </RulesSplit>
    </div>
  );
}

/**
 * Aperçu recalculé peu après la frappe (règles ou chemin testé). Astuce React : le délai
 * vit dans l'effet ; son nettoyage annule la minuterie et ignore une réponse périmée.
 */
function useAttributesPreview(path: string, content: string, probe: string) {
  const [result, setResult] = useState<{ key: string; preview: AttributesPreview } | null>(null);
  const key = `${content}\u0000${probe}`;
  useEffect(() => {
    let alive = true;
    const timer = setTimeout(() => {
      backend
        .attributesPreview(path, content, probe.trim() || null)
        .then((preview) => alive && setResult({ key, preview }))
        .catch(() => alive && setResult({ key, preview: { rules: [], files: 0, probe: [] } }));
    }, 250);
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [path, content, probe, key]);
  return { preview: result?.preview ?? null, loading: result?.key !== key };
}

/** Pastille d'un attribut, colorée selon sa famille (fins de ligne, binaire, LFS, diff). */
function AttrChip({ attr, title }: { attr: Attr; title?: string }) {
  return (
    <span className="attr-chip" data-kind={attrKind(attr)} title={title}>
      {attrText(attr)}
    </span>
  );
}

/** Règles du brouillon avec le nombre de fichiers suivis concernés (déroulables). */
function RulesPreview({
  rules,
  preview,
  loading,
}: {
  rules: AttrRule[];
  preview: AttributesPreview | null;
  loading: boolean;
}) {
  const t = useT();
  const matches = useMemo(() => new Map(preview?.rules.map((m) => [m.line, m]) ?? []), [preview]);
  return (
    <div className="ignore-preview">
      <div className="ignore-preview-head">
        <span>{t('gitattributes.preview.title')}</span>
        {preview && (
          <span className="faint">
            {t('gitattributes.preview.tracked', { count: preview.files })}
          </span>
        )}
        <span className="grow" />
        {loading && <Spinner size={12} />}
      </div>
      <div className={`ignore-preview-list${loading && preview ? ' stale' : ''}`}>
        {!rules.length ? (
          <div className="ignore-preview-empty">{t('gitattributes.preview.noRules')}</div>
        ) : (
          rules.map((rule) => (
            <RuleRow key={rule.line} rule={rule} match={matches.get(rule.line)} />
          ))
        )}
      </div>
    </div>
  );
}

/** Astuce React : `memo` évite de redessiner les règles inchangées à chaque frappe. */
const RuleRow = memo(function RuleRow({
  rule,
  match,
}: {
  rule: AttrRule;
  match: AttributesRuleMatch | undefined;
}) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const count = match?.files ?? 0;
  return (
    <>
      <button
        type="button"
        className={`attr-rule${count ? '' : ' none'}`}
        onClick={() => count && setOpen((o) => !o)}
        aria-expanded={count ? open : undefined}
      >
        <span className="attr-rule-toggle">
          {count > 0 && (open ? <ChevronDown size={12} /> : <ChevronRight size={12} />)}
        </span>
        <span className="attr-rule-line mono faint">{rule.line}</span>
        <span className="attr-rule-pattern mono">{rule.pattern}</span>
        <span className="attr-chips">
          {rule.attrs.map((attr, i) => (
            <AttrChip key={i} attr={attr} />
          ))}
        </span>
        <span className="attr-rule-count faint">
          {match
            ? count
              ? t('gitignore.preview.files', { count })
              : t('gitattributes.preview.none')
            : ''}
        </span>
      </button>
      {open && match && (
        <div className="attr-samples">
          {match.samples.map((file) => (
            <div key={file} className="ignore-entry" title={file}>
              <PathLabel path={file} />
            </div>
          ))}
          {match.files > match.samples.length && (
            <div className="ignore-preview-empty">
              {t('gitattributes.preview.more', { count: match.files - match.samples.length })}
            </div>
          )}
        </div>
      )}
    </>
  );
});

/** Attributs qui s'appliqueraient à un chemin avec le brouillon. */
function ProbePanel({
  probe,
  onProbe,
  resolved,
  loading,
}: {
  probe: string;
  onProbe: (probe: string) => void;
  resolved: ReturnType<typeof resolveAttributes> | null;
  loading: boolean;
}) {
  const t = useT();
  return (
    <div className="attr-probe">
      <label className="attr-probe-field">
        <Search size={13} />
        <input
          className="input mono"
          value={probe}
          onChange={(e) => onProbe(e.target.value)}
          placeholder={t('gitattributes.probe.placeholder')}
          spellCheck={false}
        />
      </label>
      {probe.trim() && (
        <div className={`attr-probe-result${loading ? ' stale' : ''}`}>
          {!resolved ? (
            <Spinner size={12} />
          ) : resolved.length ? (
            resolved.map(({ attr, line, macro }) => (
              <AttrChip
                key={attr.name}
                attr={attr}
                title={
                  macro
                    ? tr('gitattributes.probe.fromMacro', { line, macro })
                    : tr('gitattributes.probe.fromLine', { line })
                }
              />
            ))
          ) : (
            <span className="faint">{t('gitattributes.probe.none')}</span>
          )}
        </div>
      )}
    </div>
  );
}
