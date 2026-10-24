import { AnimatePresence, motion } from 'motion/react';
import {
  Check,
  CircleCheck,
  CircleX,
  KeyRound,
  Layers,
  Lock,
  Plus,
  RotateCcw,
  X,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { useT, type MessageKey } from '../../i18n';
import { backend } from '../../lib/backend';
import { cleanPatterns, refMatches } from '../../lib/branchPatterns';
import { DEFAULT_MAX_SUMMARY, DEFAULT_TYPES } from '../../lib/commitConvention';
import { branchLabel, mainBranches } from '../../lib/mainBranch';
import {
  definesConvention,
  emptyRules,
  inheritedList,
  inheritedValue,
  parentsOf,
  type RuleParent,
  type RuleTarget,
} from '../../lib/ruleLevels';
import { SPELL_LANGUAGES } from '../../lib/spell/languages';
import type { RepoSettings, RepoSettingsInfo, SigningFormat, SigningKey } from '../../lib/types';
import { rulesOf, useRepoSettings } from '../../store/repoSettings';
import { useRepos } from '../../store/repos';
import { useSettings } from '../../store/settings';
import { errorText, notify } from '../../store/toasts';
import { useUi } from '../../store/ui';
import { Combobox } from '../Select';
import { Segmented, Setting, Spinner, Switch } from '../ui';

/*
 * Sections partagées par trois niveaux de règles (voir lib/ruleLevels.ts) : un dépôt
 * (paramètres du dépôt), un espace de travail et le niveau commun (Réglages › Règles
 * communes). Les clés de Git (pull, élagage, signature, modèle) n'existent qu'au niveau du
 * dépôt ; les autres affichent ce qui est hérité des niveaux supérieurs, avec son origine.
 */

/* ── Outils communs ─────────────────────────────────────────────────────── */

/** Niveau édité, ses valeurs, les niveaux dont il hérite et l'enregistrement. */
interface LevelEditor {
  /** Valeurs du niveau ; `null` pendant la lecture. */
  own: RepoSettings | null;
  /** Dépôt seulement : tout ce que le moteur sait de lui. */
  info: RepoSettingsInfo | null;
  /** Dépôt seulement. */
  path: string | null;
  /** Niveaux supérieurs, du plus proche au plus général (vide : niveau commun, ou retrait). */
  parents: RuleParent[];
  update: (patch: Partial<RepoSettings>) => Promise<void>;
}

/**
 * Lecture et enregistrement immédiat d'un niveau (comme les autres réglages). Astuce React :
 * le hook relit le niveau à l'ouverture de la section (dépendances : des chaînes, pas
 * l'objet `target` recréé à chaque rendu) ; le store garde la dernière version pour les
 * autres vues (barre latérale, zone de commit…).
 */
function useLevelEditor(target: RuleTarget): LevelEditor {
  const t = useT();
  const path = target.kind === 'repo' ? target.path : null;
  const root = target.kind === 'workspace' ? target.root : null;
  const info = useRepoSettings((s) => (path ? s.infos[path] : undefined)) ?? null;
  const common = useRepoSettings((s) => s.common);
  const workspace = useRepoSettings((s) => (root ? s.workspaceRules[root] : undefined)) ?? null;
  useEffect(() => {
    const store = useRepoSettings.getState();
    if (path) {
      void store.load(path, true);
      return;
    }
    void store.loadRules({ kind: 'common' }, true).catch(() => undefined);
    if (root) void store.loadRules({ kind: 'workspace', root }, true).catch(() => undefined);
  }, [path, root]);
  const parents = useMemo<RuleParent[]>(() => {
    if (info) return parentsOf(info);
    if (root && common) return [{ level: 'common', name: '', root: null, settings: common }];
    return [];
  }, [info, root, common]);
  const own = path ? (info?.settings ?? null) : root ? workspace : common;
  const update = async (patch: Partial<RepoSettings>) => {
    const state = useRepoSettings.getState();
    try {
      if (path) {
        const current = state.infos[path];
        if (!current) return;
        const next = await state.save(path, { ...current.settings, ...patch });
        // Branches masquées : la barre latérale et le graphe sont relus.
        if (
          JSON.stringify(current.effective.hiddenBranches) !==
          JSON.stringify(next.effective.hiddenBranches)
        )
          void useRepos.getState().refresh(path);
        return;
      }
      const level = root ? ({ kind: 'workspace', root } as const) : ({ kind: 'common' } as const);
      const current = rulesOf(state, level) ?? emptyRules();
      const changed = await state.saveRules(level, { ...current, ...patch });
      for (const p of changed) void useRepos.getState().refresh(p);
    } catch (error) {
      notify.error(t(path ? 'repoSettings.saveFailed' : 'rules.saveFailed'), error, {
        path: path ?? undefined,
      });
    }
  };
  return { own, info, path, parents, update };
}

/** Éditeur du seul niveau du dépôt (sections propres au dépôt : signature). */
function useRepoSettingsEditor(path: string) {
  const { info, update } = useLevelEditor({ kind: 'repo', path });
  return { info, update };
}

/** Nom court d'un niveau : « commun », « espace : projets ». */
function useLevelName() {
  const t = useT();
  return (parent: RuleParent) =>
    parent.level === 'common'
      ? t('rules.levelCommon')
      : t('rules.levelWorkspace', { name: parent.name });
}

/** « Hérité : valeur (commun) », ou `null` sans valeur héritée. */
function useInheritedHint() {
  const t = useT();
  const levelName = useLevelName();
  return <T,>(
    parents: RuleParent[],
    pick: (s: RepoSettings) => T | null,
    format: (value: T) => string = String,
  ) => {
    const found = inheritedValue(parents, pick);
    return found
      ? t('rules.inheritedValue', { value: format(found.value), level: levelName(found.parent) })
      : null;
  };
}

/** Ouvre les Réglages sur l'éditeur des règles (communes, ou d'un espace). */
const openRules = (workspace?: string) =>
  useUi.getState().open({ kind: 'settings', section: 'rules', workspace });

function Loading() {
  return (
    <div className="details-loading">
      <Spinner />
    </div>
  );
}

/**
 * En tête des sections d'un dépôt : d'où viennent les règles héritées, liens pour les
 * modifier, et l'interrupteur pour s'en passer (`gitsune.inherit`).
 */
function InheritanceBar({ editor }: { editor: LevelEditor }) {
  const t = useT();
  const { info, path } = editor;
  if (!info || !path) return null;
  const workspace = info.workspace;
  const toggle = async (inherit: boolean) => {
    const state = useRepoSettings.getState();
    const before = state.infos[path]?.effective.hiddenBranches;
    try {
      const next = await state.setInherit(path, inherit);
      if (JSON.stringify(before) !== JSON.stringify(next.effective.hiddenBranches))
        void useRepos.getState().refresh(path);
    } catch (error) {
      notify.error(t('repoSettings.saveFailed'), error, { path });
    }
  };
  return (
    <div className={`rules-inherit${info.inherit ? '' : ' off'}`}>
      <Layers size={16} className="rules-inherit-icon" />
      <div className="grow">
        <div>
          {info.inherit
            ? workspace
              ? t('rules.repoInheritsWorkspace', { name: workspace.name })
              : t('rules.repoInherits')
            : t('rules.repoAlone')}
        </div>
        <div className="rules-inherit-links">
          <button type="button" className="btn ghost small" onClick={() => openRules()}>
            {t('rules.editCommon')}
          </button>
          {workspace && (
            <button
              type="button"
              className="btn ghost small"
              onClick={() => openRules(workspace.root)}
            >
              {t('rules.editWorkspace', { name: workspace.name })}
            </button>
          )}
        </div>
      </div>
      <Switch label={t('rules.apply')} on={info.inherit} onChange={(v) => void toggle(v)} />
    </div>
  );
}

/**
 * Champ texte enregistré à la sortie du champ ou sur Entrée (pas à chaque frappe). Avec
 * `suggestions` : liste de suggestions thémée (Combobox), une suggestion choisie est
 * enregistrée aussitôt.
 */
function CommitInput({
  value,
  onCommit,
  placeholder,
  suggestions,
  mono = true,
  type = 'text',
  width,
}: {
  value: string;
  onCommit: (value: string) => void;
  placeholder?: string;
  suggestions?: readonly string[];
  mono?: boolean;
  type?: 'text' | 'number';
  width?: number;
}) {
  const [draft, setDraft] = useState(value);
  // Valeur changée ailleurs (relecture, autre section) : le brouillon la suit.
  const [seen, setSeen] = useState(value);
  if (seen !== value) {
    setSeen(value);
    setDraft(value);
  }
  const commit = (text = draft) => text.trim() !== value && onCommit(text.trim());
  if (suggestions) {
    return (
      <Combobox
        className={mono ? 'mono' : undefined}
        style={width ? { width } : undefined}
        value={draft}
        suggestions={suggestions}
        placeholder={placeholder}
        spellCheck={false}
        onChange={setDraft}
        onPick={commit}
        onBlur={() => commit()}
        onKeyDown={(e) => e.key === 'Enter' && commit()}
      />
    );
  }
  return (
    <input
      className={`input${mono ? ' mono' : ''}`}
      style={width ? { width } : undefined}
      type={type}
      min={type === 'number' ? 20 : undefined}
      value={draft}
      placeholder={placeholder}
      spellCheck={false}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={() => commit()}
      onKeyDown={(e) => e.key === 'Enter' && commit()}
    />
  );
}

/**
 * Liste de motifs (ou de mots) : pastilles retirables, champ d'ajout (Entrée) et
 * suggestions en pointillés. `inherited` : valeurs des niveaux supérieurs, affichées avant
 * avec leur origine, non retirables ici.
 */
function ChipList({
  values,
  onChange,
  inherited = [],
  suggestions = [],
  placeholder,
  mono = true,
}: {
  values: string[];
  onChange: (values: string[]) => void;
  inherited?: { value: string; parent: RuleParent }[];
  suggestions?: string[];
  placeholder: string;
  mono?: boolean;
}) {
  const t = useT();
  const levelName = useLevelName();
  const [draft, setDraft] = useState('');
  const add = (value: string) => {
    const clean = value.trim();
    if (clean && !values.includes(clean)) onChange([...values, clean]);
    setDraft('');
  };
  const missing = suggestions.filter(
    (s) => !values.includes(s) && !inherited.some((i) => i.value === s),
  );
  return (
    <div className="chip-list">
      {values.length + inherited.length > 0 && (
        <div className="spell-words">
          {inherited.map(({ value, parent }) => (
            <span
              key={`inherited:${value}`}
              className={`spell-word inherited${mono ? ' mono' : ''}`}
              title={t('rules.inheritedChip', { level: levelName(parent) })}
            >
              {value}
              <span className={`level-badge ${parent.level}`}>{levelName(parent)}</span>
            </span>
          ))}
          <AnimatePresence initial={false}>
            {values.map((v) => (
              <motion.span
                key={v}
                className={`spell-word${mono ? ' mono' : ''}`}
                layout
                initial={{ opacity: 0, scale: 0.9 }}
                animate={{ opacity: 1, scale: 1 }}
                exit={{ opacity: 0, scale: 0.9 }}
                transition={{ duration: 0.12 }}
              >
                {v}
                <button
                  type="button"
                  className="icon-btn small"
                  title={t('repoSettings.remove', { value: v })}
                  onClick={() => onChange(values.filter((x) => x !== v))}
                >
                  <X size={12} />
                </button>
              </motion.span>
            ))}
          </AnimatePresence>
        </div>
      )}
      <form
        className="spell-add"
        onSubmit={(e) => {
          e.preventDefault();
          add(draft);
        }}
      >
        <input
          className={`input${mono ? ' mono' : ''}`}
          value={draft}
          placeholder={placeholder}
          spellCheck={false}
          onChange={(e) => setDraft(e.target.value)}
        />
        <button type="submit" className="btn" disabled={!draft.trim()}>
          <Plus size={14} /> {t('repoSettings.add')}
        </button>
      </form>
      {missing.length > 0 && (
        <div className="chip-suggestions">
          <span className="faint">{t('repoSettings.suggestions')}</span>
          {missing.map((s) => (
            <button key={s} type="button" className="chip mono" onClick={() => add(s)}>
              <Plus size={11} /> {s}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

/** Branches (locales et distantes) visées par des motifs : aperçu sous la liste (dépôt). */
function PatternPreview({ path, patterns }: { path: string | null; patterns: string[] }) {
  const t = useT();
  const refs = useRepos((s) => (path ? s.repos[path]?.refs : undefined));
  const matched = useMemo(() => {
    if (!cleanPatterns(patterns).length) return [];
    return (refs ?? [])
      .filter((r) => r.kind !== 'tag' && refMatches(r.name, patterns))
      .map((r) => r.shorthand);
  }, [refs, patterns]);
  if (!path || !cleanPatterns(patterns).length) return null;
  return (
    <p className="desc pattern-preview">
      {matched.length
        ? t('repoSettings.matches', {
            count: matched.length,
            names: matched.slice(0, 6).join(', ') + (matched.length > 6 ? '…' : ''),
          })
        : t('repoSettings.matchesNone')}
    </p>
  );
}

/** Choix « hérité / valeurs » : `inherit` représente une clé absente du niveau. */
const INHERIT = 'inherit';

/** Texte d'un niveau pour les descriptions : « ce dépôt », « cet espace »… */
const SCOPE_KEYS: Record<RuleTarget['kind'], MessageKey> = {
  repo: 'rules.scope.repo',
  workspace: 'rules.scope.workspace',
  common: 'rules.scope.common',
};

/* ── Branches ───────────────────────────────────────────────────────────── */

export function RepoBranchesSection({ target }: { target: RuleTarget }) {
  const t = useT();
  const editor = useLevelEditor(target);
  const hint = useInheritedHint();
  const { own, path, parents, update } = editor;
  const refs = useRepos((s) => (path ? s.repos[path]?.refs : undefined));
  const develop = useRepos((s) => (path ? s.repos[path]?.flow?.develop : undefined));
  if (!own) return <Loading />;
  // Branche principale devinée sans réglage (Git Flow, develop, main, master, trunk).
  const detected = path ? mainBranches(refs, develop)[0] : undefined;
  const locals = (refs ?? []).filter((r) => r.kind === 'local').map((r) => r.shorthand);
  const inheritedMain = hint(parents, (s) => s.mainBranch);
  const inheritedProtected = inheritedList(
    parents,
    (s) => s.protectedBranches,
    own.protectedBranches,
  );
  return (
    <div className="settings-section">
      <InheritanceBar editor={editor} />
      <h3>{t('repoSettings.branches.mainTitle')}</h3>
      <Setting title={t('repoSettings.branches.main')} desc={t('repoSettings.branches.mainDesc')}>
        <CommitInput
          value={own.mainBranch ?? ''}
          placeholder={
            inheritedMain ??
            (detected
              ? t('repoSettings.branches.mainAuto', { branch: branchLabel(detected) })
              : t('repoSettings.branches.mainNone'))
          }
          suggestions={locals}
          width={240}
          onCommit={(v) => void update({ mainBranch: v || null })}
        />
      </Setting>

      <h3>
        <Lock size={14} /> {t('repoSettings.branches.protectedTitle')}
      </h3>
      <p className="desc">{t('repoSettings.branches.protectedDesc')}</p>
      <ChipList
        values={own.protectedBranches}
        inherited={inheritedProtected}
        onChange={(protectedBranches) => void update({ protectedBranches })}
        suggestions={['main', 'master', 'release/*']}
        placeholder={t('repoSettings.patternPlaceholder')}
      />
      <PatternPreview
        path={path}
        patterns={[...inheritedProtected.map((i) => i.value), ...own.protectedBranches]}
      />
      <p className="desc faint">{t('repoSettings.patternHelp')}</p>
    </div>
  );
}

/* ── Récupération (pull, fetch) ─────────────────────────────────────────── */

const MINUTES = [5, 10, 15, 30, 60];

export function RepoFetchSection({ target }: { target: RuleTarget }) {
  const t = useT();
  const editor = useLevelEditor(target);
  const hint = useInheritedHint();
  const globalRebase = useSettings((s) => s.pullRebase);
  const globalMinutes = useSettings((s) => s.autoFetchMinutes);
  const { own, info, parents, update } = editor;
  if (!own) return <Loading />;
  const minutes = (count: number) =>
    count ? t('dialogs.settings.minutes', { count }) : t('repoSettings.fetch.disabled');
  // Sans réglage à ce niveau : le niveau supérieur, sinon le réglage global de Gitsune.
  const inheritedAuto =
    hint(parents, (s) => s.autoFetch, minutes) ??
    (globalMinutes
      ? t('dialogs.settings.minutes', { count: globalMinutes })
      : t('dialogs.settings.never'));
  const auto = own.autoFetch;
  const autoMode = auto === null ? INHERIT : auto === 0 ? 'off' : 'custom';
  return (
    <div className="settings-section">
      <InheritanceBar editor={editor} />
      {info && <RepoPullSettings info={info} globalRebase={globalRebase} update={update} />}

      <h3>{t('repoSettings.fetch.fetchTitle')}</h3>
      {info && (
        <Setting title={t('repoSettings.fetch.prune')} desc={t('repoSettings.fetch.pruneDesc')}>
          <Segmented<string>
            value={info.settings.prune === null ? INHERIT : info.settings.prune ? 'on' : 'off'}
            onChange={(v) => void update({ prune: v === INHERIT ? null : v === 'on' })}
            options={[
              {
                value: INHERIT,
                label: t('repoSettings.inherit'),
                title: t('repoSettings.inheritValue', {
                  value: t((info.inherited.prune ?? true) ? 'repoSettings.on' : 'repoSettings.off'),
                }),
              },
              { value: 'on', label: t('repoSettings.on') },
              { value: 'off', label: t('repoSettings.off') },
            ]}
          />
        </Setting>
      )}
      <Setting
        title={t('repoSettings.fetch.auto')}
        desc={t('repoSettings.fetch.autoDesc', {
          scope: t(SCOPE_KEYS[target.kind]),
          global: inheritedAuto,
        })}
      >
        <Segmented<string>
          value={autoMode}
          onChange={(v) =>
            void update({
              autoFetch: v === INHERIT ? null : v === 'off' ? 0 : globalMinutes || 10,
            })
          }
          options={[
            { value: INHERIT, label: t('repoSettings.inherit'), title: inheritedAuto },
            { value: 'custom', label: t('repoSettings.fetch.custom') },
            { value: 'off', label: t('repoSettings.fetch.disabled') },
          ]}
        />
      </Setting>
      <AnimatePresence initial={false}>
        {autoMode === 'custom' && (
          <motion.div
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: 'auto' }}
            exit={{ opacity: 0, height: 0 }}
            transition={{ duration: 0.16 }}
          >
            <Setting title={t('repoSettings.fetch.interval')}>
              <Segmented<string>
                value={String(auto)}
                onChange={(v) => void update({ autoFetch: Number(v) })}
                options={MINUTES.map((count) => ({
                  value: String(count),
                  label: t('dialogs.settings.minutes', { count }),
                }))}
              />
            </Setting>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

/** Stratégie de pull (clés de Git : dépôt seulement). */
function RepoPullSettings({
  info,
  globalRebase,
  update,
}: {
  info: RepoSettingsInfo;
  globalRebase: boolean;
  update: (patch: Partial<RepoSettings>) => Promise<void>;
}) {
  const t = useT();
  const { settings } = info;
  const globalPull = t(globalRebase ? 'repoSettings.fetch.rebase' : 'repoSettings.fetch.merge');
  return (
    <>
      <h3>{t('repoSettings.fetch.pullTitle')}</h3>
      <Setting title={t('repoSettings.fetch.pull')} desc={t('repoSettings.fetch.pullDesc')}>
        <Segmented<string>
          value={settings.pull ?? INHERIT}
          onChange={(v) =>
            void update({ pull: v === INHERIT ? null : (v as RepoSettings['pull']) })
          }
          options={[
            {
              value: INHERIT,
              label: t('repoSettings.inherit'),
              title: t('repoSettings.inheritValue', { value: globalPull }),
            },
            { value: 'merge', label: t('repoSettings.fetch.merge') },
            { value: 'rebase', label: t('repoSettings.fetch.rebase') },
            { value: 'ff-only', label: t('repoSettings.fetch.ffOnly') },
          ]}
        />
      </Setting>
      {settings.pull === 'ff-only' && <p className="desc">{t('repoSettings.fetch.ffOnlyDesc')}</p>}
    </>
  );
}

/* ── Signature ──────────────────────────────────────────────────────────── */

const DEFAULT_PROGRAMS: Record<SigningFormat, string> = {
  openpgp: 'gpg',
  ssh: 'ssh-keygen',
  x509: 'gpgsm',
};

type TestState =
  { kind: 'idle' } | { kind: 'running' } | { kind: 'ok' } | { kind: 'failed'; message: string };

export function RepoSigningSection({ path }: { path: string }) {
  const t = useT();
  const { info, update } = useRepoSettingsEditor(path);
  const [keys, setKeys] = useState<SigningKey[] | null>(null);
  const [test, setTest] = useState<TestState>({ kind: 'idle' });
  useEffect(() => {
    let alive = true;
    void backend.signingKeys(path).then(
      (found) => alive && setKeys(found),
      () => alive && setKeys([]),
    );
    return () => {
      alive = false;
    };
  }, [path]);
  if (!info) return <Loading />;
  const { settings, inherited } = info;
  const signing = settings.signing;
  const format = signing.format ?? inherited.signingFormat;
  const enabled = signing.enabled ?? inherited.signingEnabled;
  const key = signing.key ?? inherited.signingKey;
  const setSigning = (patch: Partial<RepoSettings['signing']>) => {
    setTest({ kind: 'idle' });
    // Dernière version enregistrée : deux changements rapprochés ne s'écrasent pas.
    const latest = useRepoSettings.getState().infos[path]?.settings.signing ?? signing;
    return update({ signing: { ...latest, ...patch } });
  };
  const runTest = async () => {
    setTest({ kind: 'running' });
    try {
      await backend.testSigning(path);
      setTest({ kind: 'ok' });
    } catch (error) {
      setTest({ kind: 'failed', message: errorText(error) });
    }
  };
  const available = (keys ?? []).filter((k) => k.format === format);
  return (
    <div className="settings-section">
      <h3>{t('repoSettings.signing.title')}</h3>
      <Setting
        title={t('repoSettings.signing.enabled')}
        desc={t('repoSettings.signing.enabledDesc')}
      >
        <Segmented<string>
          value={signing.enabled === null ? INHERIT : signing.enabled ? 'on' : 'off'}
          onChange={(v) => void setSigning({ enabled: v === INHERIT ? null : v === 'on' })}
          options={[
            {
              value: INHERIT,
              label: t('repoSettings.inherit'),
              title: t('repoSettings.inheritValue', {
                value: t(inherited.signingEnabled ? 'repoSettings.on' : 'repoSettings.off'),
              }),
            },
            { value: 'on', label: t('repoSettings.on') },
            { value: 'off', label: t('repoSettings.off') },
          ]}
        />
      </Setting>
      <Setting title={t('repoSettings.signing.format')} desc={t('repoSettings.signing.formatDesc')}>
        <Segmented<SigningFormat>
          value={format}
          onChange={(v) => void setSigning({ format: v, program: null })}
          options={[
            { value: 'openpgp', label: 'OpenPGP' },
            { value: 'ssh', label: 'SSH' },
            { value: 'x509', label: 'X.509' },
          ]}
        />
      </Setting>
      <Setting title={t('repoSettings.signing.key')} desc={t('repoSettings.signing.keyDesc')}>
        <CommitInput
          value={signing.key ?? ''}
          placeholder={
            inherited.signingKey ??
            t(format === 'ssh' ? 'repoSettings.signing.keySsh' : 'repoSettings.signing.keyGpg')
          }
          width={260}
          onCommit={(v) => void setSigning({ key: v || null })}
        />
      </Setting>
      <div className="signing-keys">
        <div className="faint signing-keys-title">
          <KeyRound size={13} /> {t('repoSettings.signing.detected')}
        </div>
        {keys === null ? (
          <Spinner />
        ) : available.length ? (
          available.map((k) => (
            <button
              key={k.id}
              type="button"
              className={`signing-key${k.id === key ? ' active' : ''}`}
              onClick={() => void setSigning({ key: k.id })}
            >
              <span className="spell-check">{k.id === key && <Check size={12} />}</span>
              <span className="grow ellipsis">{k.label}</span>
              <span className="faint mono ellipsis">{k.id}</span>
            </button>
          ))
        ) : (
          <p className="desc faint">
            {t(
              format === 'ssh' ? 'repoSettings.signing.noSshKey' : 'repoSettings.signing.noGpgKey',
            )}
          </p>
        )}
      </div>
      <Setting
        title={t('repoSettings.signing.program')}
        desc={t('repoSettings.signing.programDesc')}
      >
        <CommitInput
          value={signing.program ?? ''}
          placeholder={inherited.signingProgram ?? DEFAULT_PROGRAMS[format]}
          width={220}
          onCommit={(v) => void setSigning({ program: v || null })}
        />
      </Setting>
      <div className="signing-test">
        <button
          type="button"
          className="btn"
          disabled={test.kind === 'running'}
          onClick={() => void runTest()}
        >
          {test.kind === 'running' ? <Spinner /> : <KeyRound size={14} />}
          {t('repoSettings.signing.test')}
        </button>
        <AnimatePresence mode="wait" initial={false}>
          {test.kind === 'ok' && (
            <motion.span
              key="ok"
              className="signing-result ok"
              initial={{ opacity: 0, x: -6 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0 }}
            >
              <CircleCheck size={14} /> {t('repoSettings.signing.testOk')}
            </motion.span>
          )}
          {test.kind === 'failed' && (
            <motion.span
              key="failed"
              className="signing-result failed"
              initial={{ opacity: 0, x: -6 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0 }}
            >
              <CircleX size={14} /> {test.message}
            </motion.span>
          )}
        </AnimatePresence>
      </div>
      <p className="desc faint">
        {t(enabled ? 'repoSettings.signing.noteOn' : 'repoSettings.signing.noteOff')}{' '}
        {t('repoSettings.signing.passphrase')}
      </p>
    </div>
  );
}

/* ── Messages de commit ─────────────────────────────────────────────────── */

export function RepoMessagesSection({ target }: { target: RuleTarget }) {
  const t = useT();
  const editor = useLevelEditor(target);
  const hint = useInheritedHint();
  const levelName = useLevelName();
  const globalLanguages = useSettings((s) => s.spellLanguages);
  const { own: settings, info, parents, update } = editor;
  if (!settings) return <Loading />;
  const repo = target.kind === 'repo';
  const common = target.kind === 'common';
  // Langues : celles du niveau, sinon héritées, sinon celles des réglages.
  const inheritedLanguages = inheritedValue(parents, (s) =>
    s.spellLanguages.length ? s.spellLanguages : null,
  );
  const own = settings.spellLanguages.length > 0;
  const languages = own ? settings.spellLanguages : (inheritedLanguages?.value ?? globalLanguages);
  // Convention : groupe du niveau, sinon le groupe hérité (lecture seule ici).
  const ownConvention = definesConvention(settings);
  const inheritedConvention = inheritedValue(parents, (s) => (definesConvention(s) ? s : null));
  const conventional = settings.convention === 'conventional';
  const types = settings.conventionTypes.length ? settings.conventionTypes : DEFAULT_TYPES;
  const conventionValue = ownConvention ? (settings.convention ?? 'none') : INHERIT;
  const setConvention = (v: string) => {
    if (v === INHERIT || (common && v === 'none')) {
      // Plus de convention à ce niveau : tout le groupe est retiré.
      void update({
        convention: null,
        conventionTypes: [],
        conventionScopes: [],
        blockNonConforming: false,
      });
    } else if (v === 'conventional' && !ownConvention && inheritedConvention) {
      // Partir du groupe hérité, pour l'ajuster.
      const from = inheritedConvention.value;
      void update({
        convention: 'conventional',
        conventionTypes: [...from.conventionTypes],
        conventionScopes: [...from.conventionScopes],
        blockNonConforming: from.blockNonConforming,
      });
    } else void update({ convention: v as 'none' | 'conventional' });
  };
  const inheritedConventionText = inheritedConvention
    ? t('rules.inheritedValue', {
        value:
          inheritedConvention.value.convention === 'conventional'
            ? [
                'Conventional Commits',
                (inheritedConvention.value.conventionTypes.length
                  ? inheritedConvention.value.conventionTypes
                  : DEFAULT_TYPES
                ).join(', '),
                ...(inheritedConvention.value.blockNonConforming ? [t('rules.blocking')] : []),
              ].join(' · ')
            : t('repoSettings.messages.none'),
        level: levelName(inheritedConvention.parent),
      })
    : t('rules.noInheritedConvention');
  const maxHint = hint(parents, (s) => s.maxSummary);
  return (
    <div className="settings-section">
      <InheritanceBar editor={editor} />
      <h3>{t('repoSettings.messages.spellTitle')}</h3>
      <Setting
        title={t(repo ? 'repoSettings.messages.ownLanguages' : 'rules.ownLanguages')}
        desc={t('repoSettings.messages.ownLanguagesDesc', { scope: t(SCOPE_KEYS[target.kind]) })}
      >
        <Switch
          label={t(repo ? 'repoSettings.messages.ownLanguages' : 'rules.ownLanguages')}
          on={own}
          onChange={(on) => void update({ spellLanguages: on ? [...languages] : [] })}
        />
      </Setting>
      {!own && inheritedLanguages && (
        <p className="desc">
          {t('rules.inheritedValue', {
            value: inheritedLanguages.value.join(', '),
            level: levelName(inheritedLanguages.parent),
          })}
        </p>
      )}
      <div className={`spell-languages${own ? '' : ' off'}`}>
        {SPELL_LANGUAGES.map((l) => {
          const on = languages.includes(l.id);
          return (
            <button
              key={l.id}
              type="button"
              className={`spell-language${on ? ' active' : ''}`}
              aria-pressed={on}
              disabled={!own}
              onClick={() => {
                const next = on ? languages.filter((x) => x !== l.id) : [...languages, l.id];
                // Plus aucune langue cochée : liste vide, retour aux langues héritées.
                void update({ spellLanguages: next });
              }}
            >
              <span className="spell-check">{on && <Check size={12} />}</span>
              <span className="grow">{l.name}</span>
              <span className="faint mono">{l.short}</span>
            </button>
          );
        })}
      </div>

      <h3>{t('repoSettings.messages.conventionTitle')}</h3>
      <Setting
        title={t('repoSettings.messages.convention')}
        desc={t('repoSettings.messages.conventionDesc')}
      >
        <Segmented<string>
          value={common ? (settings.convention ?? 'none') : conventionValue}
          onChange={setConvention}
          options={[
            ...(common
              ? []
              : [
                  {
                    value: INHERIT,
                    label: t('repoSettings.inherit'),
                    title: inheritedConventionText,
                  },
                ]),
            { value: 'none', label: t('repoSettings.messages.none') },
            { value: 'conventional', label: 'Conventional Commits' },
          ]}
        />
      </Setting>
      {!common && !ownConvention && <p className="desc">{inheritedConventionText}</p>}
      <AnimatePresence initial={false}>
        {conventional && (
          <motion.div
            className="convention-options"
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: 'auto' }}
            exit={{ opacity: 0, height: 0 }}
            transition={{ duration: 0.16 }}
          >
            <div className="setting column">
              <div className="convention-head">
                <div>
                  <div>{t('repoSettings.messages.types')}</div>
                  <div className="desc">{t('repoSettings.messages.typesDesc')}</div>
                </div>
                {settings.conventionTypes.length > 0 && (
                  <button
                    type="button"
                    className="btn small ghost"
                    onClick={() => void update({ conventionTypes: [] })}
                  >
                    <RotateCcw size={13} /> {t('repoSettings.messages.resetTypes')}
                  </button>
                )}
              </div>
              <ChipList
                values={types}
                onChange={(next) => void update({ conventionTypes: next })}
                placeholder={t('repoSettings.messages.typePlaceholder')}
              />
            </div>
            <div className="setting column">
              <div>
                <div>{t('repoSettings.messages.scopes')}</div>
                <div className="desc">{t('repoSettings.messages.scopesDesc')}</div>
              </div>
              <ChipList
                values={settings.conventionScopes}
                onChange={(conventionScopes) => void update({ conventionScopes })}
                placeholder={t('repoSettings.messages.scopePlaceholder')}
              />
            </div>
            <Setting
              title={t('repoSettings.messages.block')}
              desc={t('repoSettings.messages.blockDesc')}
            >
              <Switch
                label={t('repoSettings.messages.block')}
                on={settings.blockNonConforming}
                onChange={(blockNonConforming) => void update({ blockNonConforming })}
              />
            </Setting>
          </motion.div>
        )}
      </AnimatePresence>

      <h3>{t('repoSettings.messages.formatTitle')}</h3>
      <Setting
        title={t('repoSettings.messages.maxSummary')}
        desc={t('repoSettings.messages.maxSummaryDesc')}
      >
        <CommitInput
          type="number"
          value={settings.maxSummary ? String(settings.maxSummary) : ''}
          placeholder={maxHint ?? String(DEFAULT_MAX_SUMMARY)}
          width={maxHint ? 200 : 90}
          onCommit={(v) => {
            const n = Math.round(Number(v));
            void update({ maxSummary: v && n >= 20 ? n : null });
          }}
        />
      </Setting>
      {info && <RepoTemplateSettings info={info} update={update} />}
    </div>
  );
}

/** Modèle de message (`commit.template`, clé de Git : dépôt seulement). */
function RepoTemplateSettings({
  info,
  update,
}: {
  info: RepoSettingsInfo;
  update: (patch: Partial<RepoSettings>) => Promise<void>;
}) {
  const t = useT();
  const { settings, inherited, templateText } = info;
  return (
    <>
      <Setting
        title={t('repoSettings.messages.template')}
        desc={t('repoSettings.messages.templateDesc')}
      >
        <CommitInput
          value={settings.template ?? ''}
          placeholder={inherited.template ?? '.gitmessage'}
          width={220}
          onCommit={(v) => void update({ template: v || null })}
        />
      </Setting>
      {templateText !== null && (
        <pre className="template-preview">{templateText.trimEnd() || ' '}</pre>
      )}
      {(settings.template || inherited.template) && templateText === null && (
        <p className="desc warn-text">{t('repoSettings.messages.templateUnreadable')}</p>
      )}
    </>
  );
}

/* ── Graphe ─────────────────────────────────────────────────────────────── */

const SCOPE_NAMES: Record<string, MessageKey> = {
  last: 'repoSettings.graph.last',
  all: 'repoSettings.graph.all',
  current: 'repoSettings.graph.current',
};

export function RepoGraphSection({ target }: { target: RuleTarget }) {
  const t = useT();
  const editor = useLevelEditor(target);
  const hint = useInheritedHint();
  const { own: settings, path, parents, update } = editor;
  if (!settings) return <Loading />;
  const common = target.kind === 'common';
  const inheritedHidden = inheritedList(parents, (s) => s.hiddenBranches, settings.hiddenBranches);
  const inheritedScope =
    hint(
      parents,
      (s) => s.defaultScope,
      (v) => t(SCOPE_NAMES[v]),
    ) ?? t('repoSettings.graph.last');
  return (
    <div className="settings-section">
      <InheritanceBar editor={editor} />
      <h3>{t('repoSettings.graph.hiddenTitle')}</h3>
      <p className="desc">{t('repoSettings.graph.hiddenDesc')}</p>
      <ChipList
        values={settings.hiddenBranches}
        inherited={inheritedHidden}
        onChange={(hiddenBranches) => void update({ hiddenBranches })}
        suggestions={['dependabot/*', 'renovate/*']}
        placeholder={t('repoSettings.patternPlaceholder')}
      />
      <PatternPreview
        path={path}
        patterns={[...inheritedHidden.map((i) => i.value), ...settings.hiddenBranches]}
      />
      <p className="desc faint">{t('repoSettings.patternHelp')}</p>

      <h3>{t('repoSettings.graph.scopeTitle')}</h3>
      <Setting title={t('repoSettings.graph.scope')} desc={t('repoSettings.graph.scopeDesc')}>
        <Segmented<string>
          value={settings.defaultScope ?? (common ? 'last' : INHERIT)}
          onChange={(v) =>
            void update({
              defaultScope:
                v === INHERIT || (common && v === 'last')
                  ? null
                  : (v as 'all' | 'current' | 'last'),
            })
          }
          options={[
            ...(common
              ? []
              : [{ value: INHERIT, label: t('repoSettings.inherit'), title: inheritedScope }]),
            { value: 'last', label: t('repoSettings.graph.last') },
            { value: 'all', label: t('repoSettings.graph.all') },
            { value: 'current', label: t('repoSettings.graph.current') },
          ]}
        />
      </Setting>
    </div>
  );
}
