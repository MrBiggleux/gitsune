import { AnimatePresence, motion } from 'motion/react';
import { Check, CircleCheck, CircleX, KeyRound, Lock, Plus, RotateCcw, X } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { useT } from '../../i18n';
import { backend } from '../../lib/backend';
import { cleanPatterns, refMatches } from '../../lib/branchPatterns';
import { DEFAULT_MAX_SUMMARY, DEFAULT_TYPES } from '../../lib/commitConvention';
import { branchLabel, mainBranches } from '../../lib/mainBranch';
import { SPELL_LANGUAGES } from '../../lib/spell/languages';
import type { RepoSettings, SigningFormat, SigningKey } from '../../lib/types';
import { useRepoSettings } from '../../store/repoSettings';
import { useRepos } from '../../store/repos';
import { useSettings } from '../../store/settings';
import { errorText, notify } from '../../store/toasts';
import { Combobox } from '../Select';
import { Segmented, Setting, Spinner, Switch } from '../ui';

/* ── Outils communs ─────────────────────────────────────────────────────── */

/**
 * Paramètres du dépôt et enregistrement immédiat d'une modification (comme les autres
 * réglages). Astuce React : le hook relit le dépôt à l'ouverture de la section ; le store
 * garde la dernière version pour les autres vues (barre latérale, zone de commit…).
 */
function useRepoSettingsEditor(path: string) {
  const t = useT();
  const info = useRepoSettings((s) => s.infos[path]);
  useEffect(() => {
    void useRepoSettings.getState().load(path, true);
  }, [path]);
  const update = async (patch: Partial<RepoSettings>) => {
    const current = useRepoSettings.getState().infos[path]?.settings;
    if (!current) return;
    try {
      await useRepoSettings.getState().save(path, { ...current, ...patch });
      // Branches masquées : la barre latérale et le graphe sont relus.
      if ('hiddenBranches' in patch) void useRepos.getState().refresh(path);
    } catch (error) {
      notify.error(t('repoSettings.saveFailed'), error, { path });
    }
  };
  return { info, update };
}

function Loading() {
  return (
    <div className="details-loading">
      <Spinner />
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
 * suggestions en pointillés.
 */
function ChipList({
  values,
  onChange,
  suggestions = [],
  placeholder,
  mono = true,
}: {
  values: string[];
  onChange: (values: string[]) => void;
  suggestions?: string[];
  placeholder: string;
  mono?: boolean;
}) {
  const t = useT();
  const [draft, setDraft] = useState('');
  const add = (value: string) => {
    const clean = value.trim();
    if (clean && !values.includes(clean)) onChange([...values, clean]);
    setDraft('');
  };
  const missing = suggestions.filter((s) => !values.includes(s));
  return (
    <div className="chip-list">
      {values.length > 0 && (
        <div className="spell-words">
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

/** Branches (locales et distantes) visées par des motifs : aperçu sous la liste. */
function PatternPreview({ path, patterns }: { path: string; patterns: string[] }) {
  const t = useT();
  const refs = useRepos((s) => s.repos[path]?.refs);
  const matched = useMemo(() => {
    if (!cleanPatterns(patterns).length) return [];
    return (refs ?? [])
      .filter((r) => r.kind !== 'tag' && refMatches(r.name, patterns))
      .map((r) => r.shorthand);
  }, [refs, patterns]);
  if (!cleanPatterns(patterns).length) return null;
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

/** Choix « hérité / valeurs » : `inherit` représente une clé absente du dépôt. */
const INHERIT = 'inherit';

/* ── Branches ───────────────────────────────────────────────────────────── */

export function RepoBranchesSection({ path }: { path: string }) {
  const t = useT();
  const { info, update } = useRepoSettingsEditor(path);
  const refs = useRepos((s) => s.repos[path]?.refs);
  const develop = useRepos((s) => s.repos[path]?.flow?.develop);
  if (!info) return <Loading />;
  const { settings } = info;
  // Branche principale devinée sans réglage (Git Flow, develop, main, master, trunk).
  const detected = mainBranches(refs, develop)[0];
  const locals = (refs ?? []).filter((r) => r.kind === 'local').map((r) => r.shorthand);
  return (
    <div className="settings-section">
      <h3>{t('repoSettings.branches.mainTitle')}</h3>
      <Setting title={t('repoSettings.branches.main')} desc={t('repoSettings.branches.mainDesc')}>
        <CommitInput
          value={settings.mainBranch ?? ''}
          placeholder={
            detected
              ? t('repoSettings.branches.mainAuto', { branch: branchLabel(detected) })
              : t('repoSettings.branches.mainNone')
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
        values={settings.protectedBranches}
        onChange={(protectedBranches) => void update({ protectedBranches })}
        suggestions={['main', 'master', 'release/*']}
        placeholder={t('repoSettings.patternPlaceholder')}
      />
      <PatternPreview path={path} patterns={settings.protectedBranches} />
      <p className="desc faint">{t('repoSettings.patternHelp')}</p>
    </div>
  );
}

/* ── Récupération (pull, fetch) ─────────────────────────────────────────── */

const MINUTES = [5, 10, 15, 30, 60];

export function RepoFetchSection({ path }: { path: string }) {
  const t = useT();
  const { info, update } = useRepoSettingsEditor(path);
  const globalRebase = useSettings((s) => s.pullRebase);
  const globalMinutes = useSettings((s) => s.autoFetchMinutes);
  if (!info) return <Loading />;
  const { settings, inherited } = info;
  const globalPull = t(globalRebase ? 'repoSettings.fetch.rebase' : 'repoSettings.fetch.merge');
  const globalPrune = inherited.prune ?? true;
  const auto = settings.autoFetch;
  const autoMode = auto === null ? INHERIT : auto === 0 ? 'off' : 'custom';
  return (
    <div className="settings-section">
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

      <h3>{t('repoSettings.fetch.fetchTitle')}</h3>
      <Setting title={t('repoSettings.fetch.prune')} desc={t('repoSettings.fetch.pruneDesc')}>
        <Segmented<string>
          value={settings.prune === null ? INHERIT : settings.prune ? 'on' : 'off'}
          onChange={(v) => void update({ prune: v === INHERIT ? null : v === 'on' })}
          options={[
            {
              value: INHERIT,
              label: t('repoSettings.inherit'),
              title: t('repoSettings.inheritValue', {
                value: t(globalPrune ? 'repoSettings.on' : 'repoSettings.off'),
              }),
            },
            { value: 'on', label: t('repoSettings.on') },
            { value: 'off', label: t('repoSettings.off') },
          ]}
        />
      </Setting>
      <Setting
        title={t('repoSettings.fetch.auto')}
        desc={t('repoSettings.fetch.autoDesc', {
          global: globalMinutes
            ? t('dialogs.settings.minutes', { count: globalMinutes })
            : t('dialogs.settings.never'),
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
            { value: INHERIT, label: t('repoSettings.inherit') },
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

export function RepoMessagesSection({ path }: { path: string }) {
  const t = useT();
  const { info, update } = useRepoSettingsEditor(path);
  const globalLanguages = useSettings((s) => s.spellLanguages);
  if (!info) return <Loading />;
  const { settings, inherited, templateText } = info;
  const own = settings.spellLanguages.length > 0;
  const languages = own ? settings.spellLanguages : globalLanguages;
  const conventional = settings.convention === 'conventional';
  const types = settings.conventionTypes.length ? settings.conventionTypes : DEFAULT_TYPES;
  return (
    <div className="settings-section">
      <h3>{t('repoSettings.messages.spellTitle')}</h3>
      <Setting
        title={t('repoSettings.messages.ownLanguages')}
        desc={t('repoSettings.messages.ownLanguagesDesc')}
      >
        <Switch
          label={t('repoSettings.messages.ownLanguages')}
          on={own}
          onChange={(on) => void update({ spellLanguages: on ? [...globalLanguages] : [] })}
        />
      </Setting>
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
                // Plus aucune langue cochée : liste vide, retour aux langues des réglages.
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
          value={settings.convention}
          onChange={(v) => void update({ convention: v as RepoSettings['convention'] })}
          options={[
            { value: 'none', label: t('repoSettings.messages.none') },
            { value: 'conventional', label: 'Conventional Commits' },
          ]}
        />
      </Setting>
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
          placeholder={String(DEFAULT_MAX_SUMMARY)}
          width={90}
          onCommit={(v) => {
            const n = Math.round(Number(v));
            void update({ maxSummary: v && n >= 20 ? n : null });
          }}
        />
      </Setting>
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
    </div>
  );
}

/* ── Graphe ─────────────────────────────────────────────────────────────── */

export function RepoGraphSection({ path }: { path: string }) {
  const t = useT();
  const { info, update } = useRepoSettingsEditor(path);
  if (!info) return <Loading />;
  const { settings } = info;
  return (
    <div className="settings-section">
      <h3>{t('repoSettings.graph.hiddenTitle')}</h3>
      <p className="desc">{t('repoSettings.graph.hiddenDesc')}</p>
      <ChipList
        values={settings.hiddenBranches}
        onChange={(hiddenBranches) => void update({ hiddenBranches })}
        suggestions={['dependabot/*', 'renovate/*']}
        placeholder={t('repoSettings.patternPlaceholder')}
      />
      <PatternPreview path={path} patterns={settings.hiddenBranches} />
      <p className="desc faint">{t('repoSettings.patternHelp')}</p>

      <h3>{t('repoSettings.graph.scopeTitle')}</h3>
      <Setting title={t('repoSettings.graph.scope')} desc={t('repoSettings.graph.scopeDesc')}>
        <Segmented<string>
          value={settings.defaultScope ?? 'last'}
          onChange={(v) =>
            void update({ defaultScope: v === 'last' ? null : (v as 'all' | 'current') })
          }
          options={[
            { value: 'last', label: t('repoSettings.graph.last') },
            { value: 'all', label: t('repoSettings.graph.all') },
            { value: 'current', label: t('repoSettings.graph.current') },
          ]}
        />
      </Setting>
    </div>
  );
}
