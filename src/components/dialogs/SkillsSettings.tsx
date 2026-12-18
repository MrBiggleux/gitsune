import { AnimatePresence } from 'motion/react';
import { openInSystem } from '../../lib/open';
import {
  ArrowLeft,
  Eye,
  FilePlus,
  FolderGit2,
  FolderOpen,
  Globe,
  HardDrive,
  Lock,
  PackageOpen,
  Pencil,
  PencilLine,
  Save,
  Sparkles,
  Trash2,
  Wand2,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { useT } from '../../i18n';
import {
  parseFrontmatter,
  setFrontmatterField,
  skillTemplate,
  slugify,
  withBody,
} from '../../lib/aiAssistants';
import { backend } from '../../lib/backend';
import { SKILL_TARGETS, skillDir, targetDir } from '../../lib/skillTargets';
import type { PersonalSkill, SkillTarget } from '../../lib/types';
import { aiOptions, openAiSettings, useAiEnabled } from '../../store/assist';
import { attempt, notify } from '../../store/toasts';
import { openDeployments } from '../../store/deployments';
import { useSources } from '../../store/sources';
import { useTabs } from '../../store/tabs';
import { confirm, useUi } from '../../store/ui';
import { AiWritePanel } from '../AiWritePanel';
import { Markdown } from '../Markdown';
import { Select } from '../Select';
import { SpellField } from '../SpellField';
import { Segmented, Spinner } from '../ui';
import { SourcesSettings, type SkillPlace } from './SourcesSettings';

/** Onglet affiché (gardé pendant la session quand on revient aux réglages). */
let lastPlace: SkillPlace = 'global';

/** Skills personnelles (liste vide si les dossiers sont illisibles). */
const list = () => backend.personalSkills().catch((): PersonalSkill[] => []);

/** Skill ouverte : existante (`skill`) ou nouvelle (`null`). */
type Editing = { skill: PersonalSkill | null };

/**
 * Réglages › Skills, en deux onglets :
 * - « Globales » : dossiers de l'utilisateur (`~/.claude/skills`, `~/.copilot/skills`,
 *   `~/.agents/skills`), valables dans tous les dépôts sans rien y écrire : sources
 *   partagées déployées là, et skills personnelles (celles d'une source en lecture seule) ;
 * - « Spécifiques » : sources partagées déployées dans des dépôts choisis (vue
 *   Déploiements, ou page « Assistants IA » d'un dépôt).
 * `place` : onglet à ouvrir (sinon celui de la dernière visite).
 */
export function SkillsSettings({ place: initial }: { place?: SkillPlace }) {
  const t = useT();
  const [skills, setSkills] = useState<PersonalSkill[] | null>(null);
  const [editing, setEditing] = useState<Editing | null>(null);
  // Astuce React : l'initialiseur de `useState` ne sert qu'au premier rendu ; l'onglet
  // demandé (pastille « à valider ») l'emporte sur celui de la dernière visite.
  const [place, setPlaceState] = useState<SkillPlace>(() => {
    if (initial) lastPlace = initial;
    return lastPlace;
  });
  const setPlace = (next: SkillPlace) => {
    lastPlace = next;
    setPlaceState(next);
  };

  const load = async () => setSkills(await list());
  // Relues aussi quand les sources changent (skills déployées, retirées, mises à jour).
  const sources = useSources((s) => s.info);
  useEffect(() => {
    void list().then(setSkills);
  }, [sources]);

  const remove = (skill: PersonalSkill) =>
    confirm({
      title: t('ai.skills.deleteTitle', { name: skill.name }),
      message: t('ai.skills.deleteMessage'),
      confirm: t('ai.skills.delete', { name: skill.name }),
      danger: true,
      onConfirm: async () => {
        const ok = await attempt(t('ai.skills.deleteFailed'), () =>
          backend.deletePersonalSkill(skill.target, skill.name).then(() => true),
        );
        if (!ok) return;
        notify.info(t('ai.skills.deleted'), skill.name);
        await load();
      },
    });

  if (!skills) {
    return (
      <div className="details-loading">
        <Spinner />
      </div>
    );
  }

  if (editing) {
    return (
      <div className="hooks-section">
        <SkillEditor
          skill={editing.skill}
          existing={skills}
          onSaved={() => void load()}
          onClose={() => setEditing(null)}
        />
      </div>
    );
  }

  return (
    <div className="hooks-section skills-section">
      <div className="skills-places">
        <Segmented<SkillPlace>
          value={place}
          onChange={setPlace}
          options={(['global', 'repo'] as const).map((value) => ({
            value,
            title: t(`ai.skills.placeIntro.${value}`),
            label: (
              <>
                {value === 'global' ? <Globe size={13} /> : <FolderGit2 size={13} />}
                {t(`ai.skills.places.${value}`)}
                <span className="faint">· {t(`ai.skills.places.${value}Hint`)}</span>
              </>
            ),
          }))}
        />
        <p className="faint">{t(`ai.skills.placeIntro.${place}`)}</p>
      </div>
      {place === 'repo' ? (
        <>
          <RepoPlace />
          <SourcesSettings use="skills" place="repo" />
        </>
      ) : (
        <>
          <SkillDirs skills={skills} />
          <SourcesSettings use="skills" place="global" />
          <PersonalSkills
            skills={skills}
            onEdit={(skill) => setEditing({ skill })}
            onRemove={remove}
          />
        </>
      )}
    </div>
  );
}

/** Dossiers de l'utilisateur, qui les lit, et combien de skills ils contiennent. */
function SkillDirs({ skills }: { skills: PersonalSkill[] }) {
  const t = useT();
  const info = useSources((s) => s.info);
  return (
    <div className="skills-dirs">
      <h3>
        <HardDrive size={15} /> {t('ai.skills.dirsTitle')}
      </h3>
      <ul className="hooks-list">
        {SKILL_TARGETS.map((target) => {
          const count = skills.filter((s) => s.target === target).length;
          const dir = targetDir(info, target);
          return (
            <li key={target} title={dir}>
              <span className="skills-dir-name">{t(`ai.skills.targets.${target}`)}</span>
              <span className="mono skills-dir-path">{skillDir(target)}</span>
              <span className="faint ellipsis grow">{t(`ai.skills.dirs.${target}`)}</span>
              <span className="badge">{t('ai.skills.dirCount', { count })}</span>
              <button
                type="button"
                className="icon-btn small"
                title={t('ai.skills.openFolder')}
                aria-label={t('ai.skills.openFolder')}
                disabled={count === 0}
                onClick={() => void openInSystem(dir)}
              >
                <FolderOpen size={13} />
              </button>
            </li>
          );
        })}
      </ul>
      <p className="faint">{t('ai.skills.dirsDuplicate')}</p>
    </div>
  );
}

/** Onglet « Spécifiques » : où choisir les dépôts qui reçoivent les skills des sources. */
function RepoPlace() {
  const t = useT();
  const installed = useSources((s) => !!s.info?.sources.some((x) => x.current));
  return (
    <div className="skills-repo-place">
      <button
        type="button"
        className="btn primary"
        disabled={!installed}
        onClick={() => {
          useUi.getState().close();
          useTabs.getState().activate(null);
          openDeployments();
        }}
      >
        <PackageOpen size={14} /> {t('ai.skills.repoDeploy')}
      </button>
      <div className="faint">
        <div>{t('ai.skills.repoDeployHint')}</div>
        <div>{t('ai.skills.repoSingle')}</div>
      </div>
    </div>
  );
}

/** Skills personnelles (onglet « Globales »). */
function PersonalSkills({
  skills,
  onEdit,
  onRemove,
}: {
  skills: PersonalSkill[];
  onEdit: (skill: PersonalSkill | null) => void;
  onRemove: (skill: PersonalSkill) => void;
}) {
  const t = useT();
  return (
    <>
      <div className="hooks-list-head hooks-global-head">
        <h3>
          <Wand2 size={15} /> {t('ai.skills.list')}
        </h3>
        <button type="button" className="btn small" onClick={() => onEdit(null)}>
          <FilePlus size={14} /> {t('ai.skills.add')}
        </button>
      </div>
      <p className="faint">{t('ai.skills.intro')}</p>
      {skills.length === 0 ? (
        <p className="faint">{t('ai.skills.empty')}</p>
      ) : (
        <ul className="hooks-list skills-list">
          {skills.map((skill) => (
            <li key={`${skill.target}/${skill.name}`} title={skill.path}>
              <Wand2 size={14} className="skills-icon" />
              <div className="skills-main">
                <div className="skills-title">
                  <button
                    type="button"
                    className="link-btn mono hook-name"
                    onClick={() => onEdit(skill)}
                  >
                    {skill.name}
                  </button>
                  <span className="badge">{t(`ai.skills.targets.${skill.target}`)}</span>
                  {skill.source && (
                    <span className="badge ai-managed">
                      <PackageOpen size={11} /> {t('ai.skills.sourceBadge', { name: skill.source })}
                    </span>
                  )}
                  {skill.extraFiles > 0 && (
                    <span className="badge">
                      {t('ai.skills.extraFiles', { count: skill.extraFiles })}
                    </span>
                  )}
                </div>
                {skill.description && (
                  <div className="faint ellipsis skills-desc">{skill.description}</div>
                )}
              </div>
              <button
                type="button"
                className="icon-btn small"
                title={t('ai.skills.openFolder')}
                onClick={() => void openInSystem(skill.path.replace(/[\\/]SKILL\.md$/, ''))}
              >
                <FolderOpen size={13} />
              </button>
              <button
                type="button"
                className="icon-btn small"
                title={t(skill.source ? 'ai.skills.view' : 'ai.skills.edit', { name: skill.name })}
                onClick={() => onEdit(skill)}
              >
                {skill.source ? <Eye size={13} /> : <Pencil size={13} />}
              </button>
              {!skill.source && (
                <button
                  type="button"
                  className="icon-btn small"
                  title={t('ai.skills.delete', { name: skill.name })}
                  onClick={() => onRemove(skill)}
                >
                  <Trash2 size={13} />
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

/**
 * Éditeur d'une skill : nom et assistant (nouvelle skill), description et instructions
 * avec le correcteur orthographique, aperçu Markdown, et rédaction par l'IA.
 */
function SkillEditor({
  skill,
  existing,
  onSaved,
  onClose,
}: {
  skill: PersonalSkill | null;
  existing: PersonalSkill[];
  onSaved: () => void;
  onClose: () => void;
}) {
  const t = useT();
  const aiEnabled = useAiEnabled();
  const readOnly = !!skill?.source;
  const [name, setName] = useState(skill?.name ?? '');
  const [target, setTarget] = useState<SkillTarget>(skill?.target ?? 'claude');
  const [isNew, setIsNew] = useState(!skill);
  // `saved` : contenu sur le disque (ou modèle d'une nouvelle skill), pour savoir s'il reste
  // des modifications à enregistrer ; `null` pendant la lecture.
  const [saved, setSaved] = useState<string | null>(() =>
    skill ? null : skillTemplate(t('ai.skills.namePlaceholder')),
  );
  const [draft, setDraft] = useState(saved ?? '');
  const [mode, setMode] = useState<'edit' | 'preview'>('edit');
  const [saving, setSaving] = useState(false);
  const [aiOpen, setAiOpen] = useState(false);
  const [aiRunning, setAiRunning] = useState(false);

  useEffect(() => {
    if (!skill) return;
    let alive = true;
    backend.readPersonalSkill(skill.target, skill.name).then(
      (text) => {
        if (!alive) return;
        setSaved(text);
        setDraft(text);
      },
      (error: unknown) => {
        if (!alive) return;
        notify.error(t('ai.skills.loadFailed'), error);
        onClose();
      },
    );
    return () => {
      alive = false;
    };
    // Lu une fois par skill ouverte.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [skill]);

  // Astuce React : l'en-tête n'est relu que quand le texte change, pas à chaque rendu.
  const parsed = useMemo(() => parseFrontmatter(draft), [draft]);
  const slug = slugify(name);
  const taken = isNew && existing.some((s) => s.name === slug && s.target === target);
  const dirty = saved !== null && (isNew || draft !== saved);
  const canSave = !readOnly && !saving && !aiRunning && !!slug && !taken && dirty;
  const path = `${skillDir(target)}/${slug || '…'}/SKILL.md`;

  // Nouvelle skill : le nom saisi devient aussi celui de l'en-tête.
  const rename = (value: string) => {
    setName(value);
    setDraft((d) => setFrontmatterField(d, 'name', slugify(value)));
  };

  const save = async () => {
    if (!canSave) return;
    setSaving(true);
    // `attempt` rend `undefined` en cas d'échec : l'écriture, elle, ne rend rien.
    const ok = await attempt(t('ai.skills.saveFailed'), () =>
      backend.writePersonalSkill(target, slug, draft).then(() => true),
    );
    setSaving(false);
    if (!ok) return;
    notify.success(t('ai.skills.saved'), slug);
    setSaved(draft);
    setIsNew(false);
    onSaved();
  };

  const leave = (then: () => void = onClose) => {
    if (!dirty || readOnly || (isNew && draft === saved)) return then();
    confirm({
      title: t('ai.skills.discardTitle'),
      message: t('ai.skills.discardMessage', { name: slug || t('ai.skills.add') }),
      confirm: t('ai.skills.discard'),
      danger: true,
      onConfirm: then,
    });
  };

  if (saved === null) {
    return (
      <div className="details-loading">
        <Spinner />
      </div>
    );
  }

  return (
    <div
      className="hook-editor skill-editor settings-fill"
      onKeyDown={(e) => {
        if (e.key === 's' && (e.ctrlKey || e.metaKey)) {
          e.preventDefault();
          void save();
        }
      }}
    >
      <div className="hook-editor-head">
        <button
          type="button"
          className="icon-btn small"
          title={t('ai.skills.back')}
          aria-label={t('ai.skills.back')}
          onClick={() => leave()}
        >
          <ArrowLeft size={15} />
        </button>
        {isNew ? (
          <>
            <input
              className={`input mono skill-name${taken ? ' invalid' : ''}`}
              value={name}
              autoFocus
              spellCheck={false}
              placeholder={t('ai.skills.namePlaceholder')}
              aria-label={t('ai.skills.name')}
              title={taken ? t('ai.skills.exists') : t('ai.skills.nameHint')}
              onChange={(e) => rename(e.target.value)}
            />
            <Select<SkillTarget>
              value={target}
              onChange={setTarget}
              aria-label={t('ai.skills.target')}
              options={SKILL_TARGETS.map((x) => ({
                value: x,
                label: `${t(`ai.skills.targets.${x}`)} (${skillDir(x)})`,
              }))}
            />
          </>
        ) : (
          <>
            <span className="mono hook-editor-name">{skill?.name}</span>
            <span className="badge">{t(`ai.skills.targets.${target}`)}</span>
          </>
        )}
        <span className="grow" />
        <Segmented<'edit' | 'preview'>
          value={mode}
          onChange={setMode}
          options={[
            { value: 'edit', label: <PencilLine size={13} />, title: t('ai.editor.edit') },
            { value: 'preview', label: <Eye size={13} />, title: t('ai.editor.preview') },
          ]}
        />
        {aiEnabled && !readOnly && !aiOpen && (
          <button
            type="button"
            className="btn small ghost hook-ai-open"
            onClick={() => {
              setMode('edit');
              setAiOpen(true);
            }}
          >
            <Sparkles size={14} /> {t('assist.doc.open')}
          </button>
        )}
        {readOnly ? (
          <span className="badge">
            <Lock size={11} /> {t('hooks.editor.readOnlyBadge')}
          </span>
        ) : (
          <button
            type="button"
            className="btn small primary"
            disabled={!canSave}
            onClick={() => void save()}
          >
            {saving ? <Spinner size={13} /> : <Save size={14} />} {t('ai.editor.save')}
            {dirty && !isNew && <span className="dirty-dot" title={t('ai.editor.unsaved')} />}
          </button>
        )}
      </div>
      {readOnly && skill?.source && (
        <p className="faint">{t('ai.skills.fromSource', { name: skill.source })}</p>
      )}
      {isNew && taken && <p className="skill-error">{t('ai.skills.exists')}</p>}
      <AnimatePresence initial={false}>
        {aiEnabled && aiOpen && !readOnly && (
          <AiWritePanel
            key="ai"
            texts={{
              title: t('assist.doc.skillTitle'),
              placeholder: t('assist.doc.skillPlaceholder'),
              desc: t('assist.doc.desc'),
              proposed: t('assist.doc.proposed'),
              undo: t('assist.doc.undo'),
              failed: t('assist.doc.failed'),
            }}
            current={draft}
            write={(opId, instruction, content) =>
              backend.aiAssistantFile(
                {
                  ...aiOptions(),
                  kind: 'skill',
                  path: path,
                  tools: [t(`ai.skills.targets.${target}`)],
                  content,
                  instruction,
                },
                opId,
              )
            }
            onText={setDraft}
            onRunning={setAiRunning}
            onOpenSettings={() => leave(openAiSettings)}
            onClose={() => setAiOpen(false)}
          />
        )}
      </AnimatePresence>
      {mode === 'preview' ? (
        <div className="ai-preview skill-preview">
          {parsed.fields.description && <p className="faint">{parsed.fields.description}</p>}
          {parsed.body.trim() ? (
            <Markdown source={parsed.body} rules={[]} />
          ) : (
            <span className="faint">{t('ai.editor.emptyPreview')}</span>
          )}
        </div>
      ) : (
        <>
          <label className="field">
            <span className="field-label">{t('ai.skills.description')}</span>
            {readOnly || aiRunning ? (
              <input className="input" value={parsed.fields.description ?? ''} readOnly />
            ) : (
              <SpellField
                className="input"
                value={parsed.fields.description ?? ''}
                placeholder={t('ai.skills.descriptionPlaceholder')}
                onChange={(value) => setDraft((d) => setFrontmatterField(d, 'description', value))}
              />
            )}
          </label>
          <div className="field skill-body">
            <span className="field-label">{t('ai.skills.body')}</span>
            {readOnly || aiRunning ? (
              <textarea className="textarea mono" value={parsed.body} readOnly />
            ) : (
              <SpellField
                multiline
                className="textarea mono"
                value={parsed.body}
                onChange={(value) => setDraft((d) => withBody(d, value))}
              />
            )}
          </div>
        </>
      )}
      <p className="faint hooks-hint mono ellipsis" title={skill?.path ?? path}>
        {skill?.path ?? path}
      </p>
    </div>
  );
}
