import { AnimatePresence, motion } from 'motion/react';
import {
  ArrowRightLeft,
  BarChart3,
  Check,
  CircleArrowUp,
  CircleHelp,
  ScrollText,
  FolderGit2,
  FolderPlus,
  GitBranch,
  Link2,
  Info,
  Monitor,
  Moon,
  Palette,
  Plus,
  RefreshCw,
  RotateCcw,
  Settings,
  Sun,
  Trash2,
  X,
  Tags,
  Webhook,
  FolderOpen,
  UserRound,
  KeyRound,
  Layers,
  ListChecks,
  Sparkles,
  SquareTerminal,
  Wand2,
} from 'lucide-react';
import { useEffect, useState, type ReactNode } from 'react';
import { TerminalSettings } from './TerminalSettings';
import { useT, type MessageKey } from '../../i18n';
import { openLogsFolder } from '../../lib/appLog';
import { parseCoAuthor } from '../../lib/coAuthors';
import { backend } from '../../lib/backend';
import { describeError } from '../../i18n/errors';
import { useUpdates } from '../../store/updates';
import { useWorkspaces } from '../../store/workspaces';
import { SIDEBAR_SECTION_LABELS, SIDEBAR_SECTIONS } from '../../lib/sidebarSections';
import { isWindows } from '../../lib/platform';
import { themeName } from '../../lib/themeName';
import type { LiteMode } from '../../lib/renderMode';
import { useRenderEnv } from '../../lib/renderMode';
import { isHighContrast, THEMES, type ThemeInfo } from '../../lib/themes';
import {
  useLiteMode,
  useSystemContrast,
  useSystemForcedColors,
  useThemeKind,
  useThemePalette,
} from '../../hooks/useTheme';
import { showSection } from '../repo/sidebarMenu';
import {
  CODE_FONTS,
  UI_SCALE_MAX,
  UI_SCALE_MIN,
  useSettings,
  type CodeFont,
  type Density,
  type DetailsPosition,
  type TabsPosition,
  type ThemeMode,
} from '../../store/settings';
import { repoName } from '../../store/recent';
import { notify } from '../../store/toasts';
import { confirm, useUi } from '../../store/ui';
import { Modal, Segmented, Setting, Spinner, Switch } from '../ui';
import { Select } from '../Select';
import type { ExternalGitInfo, GitEngine } from '../../lib/types';
import type { DialogProps } from './Dialogs';
import { LanguageSelect } from './LanguageSelect';
import { FolderInput } from './SimpleDialogs';
import { isMac, SHORTCUTS, shortcutText, type ShortcutName } from '../../lib/shortcuts';
import { useHelp } from '../../store/help';
import { useOnboarding } from '../../store/onboarding';
import { ShortcutKeys } from '../ShortcutKeys';
import { AccountsSettings } from './AccountsDialog';
import { GlobalHooksSettings } from './GlobalHooksSettings';
import { LinksSettings } from './LinksSettings';
import { LabelSettings } from '../RepoLabels';
import { SpellSettings } from './SpellSettings';
import { SpellCheck } from 'lucide-react';
import { GlobalIdentitySettings } from './IdentityForm';
import { RulesSettings } from './RulesSettings';
import { AiSettings } from './AiSettings';
import { MergeToolSettings } from './MergeToolSettings';
import { SkillsSettings } from './SkillsSettings';
import { TransferSettings } from './TransferSettings';
import { useAiEnabled } from '../../store/assist';

type Section =
  | 'appearance'
  | 'labels'
  | 'spelling'
  | 'assist'
  | 'skills'
  | 'accounts'
  | 'ssh'
  | 'git'
  | 'terminal'
  | 'rules'
  | 'hooks'
  | 'links'
  | 'transfer'
  | 'stats'
  | 'about';

/** Sections des Réglages, par groupes (séparés dans la navigation). */
const GROUPS: { id: string; sections: { id: Section; icon: ReactNode }[] }[] = [
  {
    id: 'general',
    sections: [
      { id: 'appearance', icon: <Palette size={16} /> },
      { id: 'labels', icon: <Tags size={16} /> },
      { id: 'spelling', icon: <SpellCheck size={16} /> },
      { id: 'assist', icon: <Sparkles size={16} /> },
      { id: 'skills', icon: <Wand2 size={16} /> },
    ],
  },
  {
    id: 'accounts',
    sections: [
      { id: 'accounts', icon: <UserRound size={16} /> },
      { id: 'ssh', icon: <KeyRound size={16} /> },
    ],
  },
  {
    id: 'git',
    sections: [
      { id: 'git', icon: <GitBranch size={16} /> },
      { id: 'terminal', icon: <SquareTerminal size={16} /> },
      { id: 'rules', icon: <Layers size={16} /> },
      { id: 'hooks', icon: <Webhook size={16} /> },
      { id: 'links', icon: <Link2 size={16} /> },
    ],
  },
  {
    id: 'app',
    sections: [
      { id: 'transfer', icon: <ArrowRightLeft size={16} /> },
      { id: 'stats', icon: <BarChart3 size={16} /> },
      { id: 'about', icon: <Info size={16} /> },
    ],
  },
];
const SECTIONS = GROUPS.flatMap((g) => g.sections);

export function SettingsDialog({ dialog, open, onClose }: DialogProps<'settings'>) {
  const t = useT();
  // Fonctions IA désactivées : pas de section Skills (Réglages › IA reste, pour les rétablir).
  const aiEnabled = useAiEnabled();
  const groups = aiEnabled
    ? GROUPS
    : GROUPS.map((g) => ({ ...g, sections: g.sections.filter((s) => s.id !== 'skills') }));
  const [section, setSection] = useState<Section>(() => {
    // « Comptes » ouvert sur l'onglet SSH (anciens liens) : la section Clés SSH.
    // « Sources partagées » (anciens liens) : réparties dans Skills et Hooks.
    const wanted =
      dialog.section === 'accounts' && dialog.tab === 'ssh'
        ? 'ssh'
        : dialog.section === 'sources'
          ? aiEnabled
            ? 'skills'
            : 'hooks'
          : dialog.section;
    return SECTIONS.some((s) => s.id === wanted) ? (wanted as Section) : 'appearance';
  });
  // Règles : niveau édité (un espace de travail, sinon le commun).
  const [rulesWorkspace, setRulesWorkspace] = useState<string | null>(dialog.workspace ?? null);
  const openRules = (root: string) => {
    setRulesWorkspace(root);
    setSection('rules');
  };
  return (
    <Modal
      open={open}
      onClose={onClose}
      title={t('dialogs.settings.title')}
      icon={<Settings size={18} />}
      width={860}
      className="settings-dialog"
      resizable="settings"
    >
      <div className="settings-layout">
        <nav className="settings-nav">
          {groups.map((group, gi) => (
            <div key={group.id} className="settings-nav-group" role="group">
              {gi > 0 && <span className="settings-nav-separator" aria-hidden />}
              <span className="settings-nav-title">
                {t(`dialogs.settings.groups.${group.id}` as MessageKey)}
              </span>
              {group.sections.map((s) => (
                <button
                  key={s.id}
                  type="button"
                  className={`settings-nav-item${section === s.id ? ' active' : ''}`}
                  onClick={() => setSection(s.id)}
                >
                  {/* Astuce React : `layoutId` fait glisser le même élément d'un bouton à l'autre. */}
                  {section === s.id && (
                    <motion.span layoutId="settings-nav-pill" className="settings-nav-pill" />
                  )}
                  <span className="settings-nav-icon">{s.icon}</span>
                  <span>{t(`dialogs.settings.sections.${s.id}`)}</span>
                </button>
              ))}
            </div>
          ))}
        </nav>
        <div className="settings-content">
          <AnimatePresence mode="wait" initial={false}>
            <motion.div
              key={section}
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -4 }}
              transition={{ duration: 0.14 }}
            >
              {section === 'appearance' && <Appearance />}
              {section === 'accounts' && (
                <AccountsSettings accountId={dialog.accountId} view="accounts" />
              )}
              {section === 'ssh' && <AccountsSettings view="ssh" />}
              {section === 'git' && <GitSettings onRules={openRules} />}
              {section === 'terminal' && <TerminalSettings />}
              {section === 'rules' && (
                <RulesSettings workspace={rulesWorkspace} onWorkspace={setRulesWorkspace} />
              )}
              {section === 'hooks' && <GlobalHooksSettings place={dialog.place} />}
              {section === 'links' && <LinksSettings />}
              {section === 'labels' && (
                <div className="settings-section">
                  <LabelSettings />
                </div>
              )}
              {section === 'spelling' && <SpellSettings />}
              {section === 'assist' && <AiSettings />}
              {section === 'skills' && aiEnabled && <SkillsSettings place={dialog.place} />}
              {section === 'transfer' && (
                <TransferSettings onAccounts={() => setSection('accounts')} />
              )}
              {section === 'stats' && <Stats />}
              {section === 'about' && <About />}
            </motion.div>
          </AnimatePresence>
        </div>
      </div>
    </Modal>
  );
}

/* ── Apparence ───────────────────────────────────────────────────────────── */

/** Accents proposés : couleurs des branches du graphe (variables du thème). */
const ACCENTS = [
  '--lane-1',
  '--lane-0',
  '--lane-3',
  '--lane-2',
  '--lane-6',
  '--lane-5',
  '--lane-4',
];

function Appearance() {
  const t = useT();
  const s = useSettings();
  const kind = useThemeKind();
  const palette = useThemePalette(kind);
  const systemContrast = useSystemContrast();
  const systemForced = useSystemForcedColors();
  const dark = THEMES.filter((theme) => theme.kind === 'dark');
  const light = THEMES.filter((theme) => theme.kind === 'light');

  return (
    <div className="settings-section">
      <Setting title={t('dialogs.settings.language')} desc={t('dialogs.settings.languageDesc')}>
        <LanguageSelect />
      </Setting>
      <h3>{t('dialogs.settings.theme')}</h3>
      <Setting title={t('dialogs.settings.mode')} desc={t('dialogs.settings.modeDesc')}>
        <Segmented<ThemeMode>
          value={s.theme}
          onChange={(theme) => s.set({ theme })}
          options={[
            {
              value: 'system',
              label: (
                <>
                  <Monitor size={13} /> {t('dialogs.settings.modeSystem')}
                </>
              ),
            },
            {
              value: 'dark',
              label: (
                <>
                  <Moon size={13} /> {t('dialogs.settings.modeDark')}
                </>
              ),
            },
            {
              value: 'light',
              label: (
                <>
                  <Sun size={13} /> {t('dialogs.settings.modeLight')}
                </>
              ),
            },
          ]}
        />
      </Setting>
      <div className="theme-family">
        <div className="theme-family-title">
          <Moon size={13} /> {t('dialogs.settings.darkThemes')}
          {kind === 'dark' && <span className="badge accent">{t('dialogs.settings.shown')}</span>}
        </div>
        <div className="theme-grid">
          {dark.map((theme) => (
            <ThemeCard
              key={theme.id}
              theme={theme}
              selected={s.darkTheme === theme.id}
              onSelect={() =>
                s.set({ darkTheme: theme.id, ...(s.theme === 'light' && { theme: 'dark' }) })
              }
            />
          ))}
        </div>
      </div>
      <div className="theme-family">
        <div className="theme-family-title">
          <Sun size={13} /> {t('dialogs.settings.lightThemes')}
          {kind === 'light' && <span className="badge accent">{t('dialogs.settings.shown')}</span>}
        </div>
        <div className="theme-grid">
          {light.map((theme) => (
            <ThemeCard
              key={theme.id}
              theme={theme}
              selected={s.lightTheme === theme.id}
              onSelect={() =>
                s.set({ lightTheme: theme.id, ...(s.theme === 'dark' && { theme: 'light' }) })
              }
            />
          ))}
        </div>
      </div>

      <Setting
        title={t('dialogs.settings.systemContrast')}
        desc={t(
          systemForced
            ? 'dialogs.settings.systemContrastForced'
            : systemContrast
              ? 'dialogs.settings.systemContrastOn'
              : 'dialogs.settings.systemContrastDesc',
        )}
      >
        <Switch
          label={t('dialogs.settings.systemContrast')}
          on={s.systemContrast}
          onChange={(systemContrast) => s.set({ systemContrast })}
        />
      </Setting>

      <Setting
        title={t('dialogs.settings.accent')}
        desc={t(
          isHighContrast(palette)
            ? 'dialogs.settings.accentHighContrast'
            : 'dialogs.settings.accentDesc',
        )}
      >
        <div className="accent-swatches">
          <button
            type="button"
            className={`swatch theme-accent${!s.accent ? ' selected' : ''}`}
            title={t('dialogs.settings.accentTheme')}
            onClick={() => s.set({ accent: '' })}
          >
            {!s.accent && <Check size={12} />}
          </button>
          {ACCENTS.map((v) => {
            const value = readVar(v);
            return (
              <button
                key={v}
                type="button"
                className={`swatch${s.accent && s.accent === value ? ' selected' : ''}`}
                style={{ background: `var(${v})` }}
                title={value}
                onClick={() => s.set({ accent: value })}
              >
                {s.accent && s.accent === value && <Check size={12} />}
              </button>
            );
          })}
          <label className="swatch custom" title={t('dialogs.settings.accentCustom')}>
            <input
              type="color"
              value={s.accent || readVar('--accent') || '#888888'}
              onChange={(e) => s.set({ accent: e.target.value })}
            />
            <Plus size={12} />
          </label>
          {s.accent && (
            <button
              type="button"
              className="icon-btn small"
              title={t('dialogs.settings.reset')}
              onClick={() => s.set({ accent: '' })}
            >
              <RotateCcw size={13} />
            </button>
          )}
        </div>
      </Setting>

      <h3>{t('dialogs.settings.display')}</h3>
      <UiScaleSetting />
      <Setting title={t('dialogs.settings.density')} desc={t('dialogs.settings.densityDesc')}>
        <Segmented<Density>
          value={s.density}
          onChange={(density) => s.set({ density })}
          options={[
            { value: 'compact', label: t('dialogs.settings.densityCompact') },
            { value: 'normal', label: t('dialogs.settings.densityNormal') },
            { value: 'comfortable', label: t('dialogs.settings.densityComfortable') },
          ]}
        />
      </Setting>
      <Setting title={t('dialogs.settings.codeFont')} desc={t('dialogs.settings.codeFontDesc')}>
        <Select<CodeFont>
          className="settings-select"
          value={s.codeFont}
          onChange={(codeFont) => s.set({ codeFont })}
          options={[
            { value: 'system', label: t('dialogs.settings.codeFontSystem') },
            { value: 'jetbrains', label: 'JetBrains Mono' },
            { value: 'fira', label: 'Fira Code' },
          ]}
        />
      </Setting>
      <Setting
        title={t('dialogs.settings.codeSize')}
        desc={t('dialogs.settings.codeSizeValue', { size: s.codeSize })}
      >
        <input
          className="range"
          type="range"
          min={10}
          max={16}
          step={0.5}
          value={s.codeSize}
          onChange={(e) => s.set({ codeSize: Number(e.target.value) })}
          style={{ fontFamily: CODE_FONTS[s.codeFont] }}
        />
      </Setting>
      <Setting
        title={t('dialogs.settings.tabsPosition')}
        desc={t('dialogs.settings.tabsPositionDesc')}
      >
        <Segmented<TabsPosition>
          value={s.tabsPosition}
          onChange={(tabsPosition) => s.set({ tabsPosition })}
          options={[
            { value: 'top', label: t('dialogs.settings.tabsTop') },
            { value: 'side', label: t('dialogs.settings.tabsSide') },
          ]}
        />
      </Setting>
      <Setting
        title={t('dialogs.settings.detailsPosition')}
        desc={t('dialogs.settings.detailsPositionDesc')}
      >
        <Segmented<DetailsPosition>
          value={s.detailsPosition}
          onChange={(detailsPosition) => s.set({ detailsPosition })}
          options={[
            { value: 'right', label: t('dialogs.settings.detailsRight') },
            { value: 'bottom', label: t('dialogs.settings.detailsBottom') },
          ]}
        />
      </Setting>
      <Setting
        title={t('dialogs.settings.tabBranches')}
        desc={t('dialogs.settings.tabBranchesDesc')}
      >
        <Switch on={s.tabBranches} onChange={(tabBranches) => s.set({ tabBranches })} />
      </Setting>
      <Setting title={t('dialogs.settings.animations')} desc={t('dialogs.settings.animationsDesc')}>
        <Switch on={s.animations} onChange={(animations) => s.set({ animations })} />
      </Setting>
      <LiteModeSetting />
      <Setting
        title={t('dialogs.settings.relativeDates')}
        desc={t('dialogs.settings.relativeDatesDesc')}
      >
        <Switch on={s.relativeDates} onChange={(relativeDates) => s.set({ relativeDates })} />
      </Setting>
      <Setting title={t('dialogs.settings.fileIcons')} desc={t('dialogs.settings.fileIconsDesc')}>
        <Switch on={s.fileIcons} onChange={(fileIcons) => s.set({ fileIcons })} />
      </Setting>
      <Setting
        title={t('dialogs.settings.graphIssues')}
        desc={t('dialogs.settings.graphIssuesDesc')}
      >
        <Switch on={s.graphIssues} onChange={(graphIssues) => s.set({ graphIssues })} />
      </Setting>
      <Setting title={t('dialogs.settings.lineCounts')} desc={t('dialogs.settings.lineCountsDesc')}>
        <Switch on={s.lineCounts} onChange={(lineCounts) => s.set({ lineCounts })} />
      </Setting>
      <Setting
        title={t('dialogs.settings.remoteMergeMarks')}
        desc={t('dialogs.settings.remoteMergeMarksDesc')}
      >
        <Switch
          on={s.remoteMergeMarks}
          onChange={(remoteMergeMarks) => s.set({ remoteMergeMarks })}
        />
      </Setting>
      {isWindows && (
        <Setting title={t('dialogs.settings.jumpList')} desc={t('dialogs.settings.jumpListDesc')}>
          <Switch
            label={t('dialogs.settings.jumpList')}
            on={s.jumpList}
            onChange={(jumpList) => s.set({ jumpList })}
          />
        </Setting>
      )}
      {isMac && (
        <Setting title={t('dialogs.settings.dockMenu')} desc={t('dialogs.settings.dockMenuDesc')}>
          <Switch
            label={t('dialogs.settings.dockMenu')}
            on={s.jumpList}
            onChange={(jumpList) => s.set({ jumpList })}
          />
        </Setting>
      )}
      <h3>{t('dialogs.settings.sidebar')}</h3>
      <p className="faint">{t('dialogs.settings.sidebarDesc')}</p>
      {SIDEBAR_SECTIONS.map((section) => (
        <Setting
          key={section}
          title={t(SIDEBAR_SECTION_LABELS[section])}
          desc={
            section === 'prs' || section === 'issues'
              ? t('dialogs.settings.sidebarCounted')
              : undefined
          }
        >
          <Switch
            label={t(SIDEBAR_SECTION_LABELS[section])}
            on={!s.sidebarHidden.includes(section)}
            onChange={(on) => showSection(section, on)}
          />
        </Setting>
      ))}
    </div>
  );
}

/** Valeur calculée d'une variable CSS du thème courant. */
const readVar = (name: string) =>
  getComputedStyle(document.documentElement).getPropertyValue(name).trim();

/**
 * Carte de thème avec un aperçu réel : la miniature porte `data-palette`/`data-kind`, donc
 * les variables du thème s'y appliquent comme sur l'application.
 */
function ThemeCard({
  theme,
  selected,
  onSelect,
}: {
  theme: ThemeInfo;
  selected: boolean;
  onSelect: () => void;
}) {
  const lanes = [0, 1, 2];
  return (
    <button
      type="button"
      className={`theme-card${selected ? ' selected' : ''}`}
      onClick={onSelect}
      aria-pressed={selected}
    >
      <div className="theme-preview" data-palette={theme.id} data-kind={theme.kind}>
        <div className="tp-tabs">
          <span className="tp-tab active" />
          <span className="tp-tab" />
          <span className="tp-accent" />
        </div>
        <div className="tp-body">
          <div className="tp-side">
            <span />
            <span />
            <span />
          </div>
          <svg className="tp-graph" viewBox="0 0 44 56" preserveAspectRatio="none">
            <path d="M10 0 V56" stroke="var(--lane-0)" strokeWidth="2.4" fill="none" />
            <path
              d="M10 14 C10 22 22 18 22 26 V44 C22 50 10 46 10 52"
              stroke="var(--lane-1)"
              strokeWidth="2.4"
              fill="none"
            />
            <path
              d="M22 30 C22 36 34 32 34 40"
              stroke="var(--lane-2)"
              strokeWidth="2.4"
              fill="none"
            />
            {lanes.map((l) => (
              <circle
                key={l}
                cx={[10, 22, 34][l]}
                cy={[8, 30, 42][l]}
                r="3.4"
                fill={`var(--lane-${l})`}
              />
            ))}
          </svg>
          <div className="tp-rows">
            <span style={{ width: '82%' }} />
            <span style={{ width: '64%' }} />
            <span className="tp-sel" style={{ width: '74%' }} />
            <span style={{ width: '56%' }} />
          </div>
        </div>
      </div>
      <div className="theme-card-name">
        {themeName(theme)}
        {selected && (
          <motion.span
            className="theme-check"
            initial={{ scale: 0 }}
            animate={{ scale: 1 }}
            transition={{ type: 'spring', stiffness: 500, damping: 25 }}
          >
            <Check size={11} />
          </motion.span>
        )}
      </div>
    </button>
  );
}

/**
 * Co-auteurs IA ajoutés à la liste de la zone de commit (« Nom <adresse> », un par ligne).
 * Astuce React : le texte est un état local pendant la saisie ; le store n'est écrit qu'en
 * quittant le champ (lignes vides retirées).
 */
function AiCoAuthorsSetting() {
  const t = useT();
  const saved = useSettings((s) => s.aiCoAuthors);
  const set = useSettings((s) => s.set);
  const [draft, setDraft] = useState<string | null>(null);
  const invalid = (draft ?? saved.join('\n'))
    .split('\n')
    .filter((l) => l.trim() && !parseCoAuthor(l));
  return (
    <Setting title={t('dialogs.settings.aiCoAuthors')} desc={t('dialogs.settings.aiCoAuthorsDesc')}>
      <div className="settings-coauthors">
        <textarea
          className="textarea mono"
          rows={3}
          spellCheck={false}
          placeholder="Codex <codex@exemple.fr>"
          value={draft ?? saved.join('\n')}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={() => {
            if (draft === null) return;
            set({
              aiCoAuthors: draft
                .split('\n')
                .map((l) => l.trim())
                .filter(Boolean),
            });
            setDraft(null);
          }}
        />
        {invalid.length > 0 && (
          <div className="desc warn">
            {t('dialogs.settings.aiCoAuthorsInvalid', { line: invalid[0] })}
          </div>
        )}
      </div>
    </Setting>
  );
}

/* ── Git ─────────────────────────────────────────────────────────────────── */

function GitSettings({ onRules }: { onRules: (root: string) => void }) {
  const t = useT();
  const s = useSettings();
  return (
    <div className="settings-section">
      <h3>{t('identity.sections.identity')}</h3>
      <GlobalIdentitySettings />
      <AiCoAuthorsSetting />
      <h3>{t('dialogs.settings.engineTitle')}</h3>
      <EngineSetting />
      <h3>{t('dialogs.settings.sync')}</h3>
      <Setting title={t('dialogs.settings.pullRebase')} desc={t('dialogs.settings.pullRebaseDesc')}>
        <Switch on={s.pullRebase} onChange={(pullRebase) => s.set({ pullRebase })} />
      </Setting>
      <Setting
        title={t('dialogs.settings.fetchOnSync')}
        desc={t('dialogs.settings.fetchOnSyncDesc')}
      >
        <Switch
          label={t('dialogs.settings.fetchOnSync')}
          on={s.fetchOnSync}
          onChange={(fetchOnSync) => s.set({ fetchOnSync })}
        />
      </Setting>
      <Setting title={t('readme.onOpen')} desc={t('readme.onOpenHint')}>
        <Switch
          label={t('readme.onOpen')}
          on={s.readmeOnOpen}
          onChange={(readmeOnOpen) => s.set({ readmeOnOpen })}
        />
      </Setting>
      <Setting
        title={t('dialogs.settings.reviewWatch')}
        desc={t('dialogs.settings.reviewWatchDesc')}
      >
        <Switch
          label={t('dialogs.settings.reviewWatch')}
          on={s.reviewWatch}
          onChange={(reviewWatch) => s.set({ reviewWatch })}
        />
      </Setting>
      <Setting title={t('dialogs.settings.autoFetch')} desc={t('dialogs.settings.autoFetchDesc')}>
        <Segmented<string>
          value={String(s.autoFetchMinutes)}
          onChange={(v) => s.set({ autoFetchMinutes: Number(v) })}
          options={[
            { value: '0', label: t('dialogs.settings.never') },
            ...[5, 10, 30].map((count) => ({
              value: String(count),
              label: t('dialogs.settings.minutes', { count }),
            })),
          ]}
        />
      </Setting>
      <Setting
        title={t('dialogs.settings.backgroundFetch')}
        desc={t('dialogs.settings.backgroundFetchDesc')}
      >
        <Switch
          label={t('dialogs.settings.backgroundFetch')}
          on={s.backgroundFetch && s.autoFetchMinutes > 0}
          onChange={(backgroundFetch) =>
            s.set({
              backgroundFetch,
              ...(backgroundFetch && !s.autoFetchMinutes ? { autoFetchMinutes: 10 } : {}),
            })
          }
        />
      </Setting>
      <h3>{t('dialogs.settings.graph')}</h3>
      <Setting title={t('dialogs.settings.stashes')} desc={t('dialogs.settings.stashesDesc')}>
        <Switch
          on={s.showStashesInGraph}
          onChange={(showStashesInGraph) => s.set({ showStashesInGraph })}
        />
      </Setting>
      <Setting title={t('dialogs.settings.gravatar')} desc={t('dialogs.settings.gravatarDesc')}>
        <Switch
          label={t('dialogs.settings.gravatar')}
          on={s.gravatar}
          onChange={(gravatar) => s.set({ gravatar })}
        />
      </Setting>
      <h3>{t('dialogs.settings.cloning')}</h3>
      <div className="setting column">
        <div>
          <div>{t('dialogs.settings.cloneDir')}</div>
          <div className="desc">{t('dialogs.settings.cloneDirDesc')}</div>
        </div>
        <FolderInput
          value={s.cloneDir}
          onChange={(cloneDir) => s.set({ cloneDir })}
          title={t('dialogs.settings.cloneDir')}
          placeholder={t('dialogs.settings.cloneDirAuto')}
        />
      </div>
      <Setting
        title={t('dialogs.settings.cloneFromClipboard')}
        desc={t('dialogs.settings.cloneFromClipboardDesc')}
      >
        <Switch
          label={t('dialogs.settings.cloneFromClipboard')}
          on={s.cloneFromClipboard}
          onChange={(cloneFromClipboard) => s.set({ cloneFromClipboard })}
        />
      </Setting>
      <Setting
        title={t('dialogs.settings.linkHandlers')}
        desc={t('dialogs.settings.linkHandlersDesc')}
      >
        <Switch
          label={t('dialogs.settings.linkHandlers')}
          on={s.linkHandlers}
          onChange={(linkHandlers) => s.set({ linkHandlers })}
        />
      </Setting>
      <h3>{t('dialogs.settings.mergeToolTitle')}</h3>
      <MergeToolSettings />
      <h3>{t('workspaces.title')}</h3>
      <WorkspaceSettings onRules={onRules} />
    </div>
  );
}

/**
 * Espaces de travail : liste, ajout, retrait (les dépôts s'affichent sur l'accueil), et accès
 * aux règles de chacun (Réglages › Règles communes, sur cet espace).
 */
function WorkspaceSettings({ onRules }: { onRules: (root: string) => void }) {
  const t = useT();
  const workspaces = useWorkspaces((s) => s.workspaces);
  const scans = useWorkspaces((s) => s.scans);
  return (
    <div className="setting column">
      <div className="desc">{t('workspaces.description')}</div>
      <div className="ws-settings-list">
        {workspaces.map((w) => {
          const scan = scans[w.path];
          return (
            <div key={w.path} className="ws-settings-row">
              <FolderGit2 size={15} />
              <span className="grow ellipsis mono" title={w.path}>
                {w.path}
              </span>
              <span className="faint">
                {scan?.loading
                  ? t('workspaces.scanning')
                  : scan?.scan
                    ? t('workspaces.repos', { count: scan.scan.repos.length })
                    : ''}
              </span>
              <button
                type="button"
                className="btn ghost small"
                title={t('rules.workspaceRulesTitle')}
                onClick={() => onRules(w.path)}
              >
                <ListChecks size={13} /> {t('rules.workspaceRules')}
              </button>
              <button
                type="button"
                className="icon-btn small"
                title={t('workspaces.refresh')}
                onClick={() => void useWorkspaces.getState().scan(w.path)}
              >
                <RefreshCw size={13} />
              </button>
              <button
                type="button"
                className="icon-btn small"
                title={t('workspaces.remove')}
                onClick={() =>
                  confirm({
                    title: t('workspaces.removeTitle', { name: repoName(w.path) }),
                    message: t('workspaces.removeMessage'),
                    confirm: t('common.remove'),
                    danger: true,
                    onConfirm: () => useWorkspaces.getState().remove(w.path),
                  })
                }
              >
                <Trash2 size={13} />
              </button>
            </div>
          );
        })}
      </div>
      <button
        type="button"
        className="btn small"
        onClick={async () => {
          const path = await backend.pickFolder(t('workspaces.pickTitle'));
          if (path) await useWorkspaces.getState().add(path);
        }}
      >
        <FolderPlus size={14} /> {t('workspaces.add')}
      </button>
    </div>
  );
}

/* ── Statistiques ────────────────────────────────────────────────────────── */

function Stats() {
  const t = useT();
  const { myEmails, set } = useSettings();
  const [email, setEmail] = useState('');
  const add = (value: string) => {
    const v = value.trim().toLowerCase();
    if (!v || myEmails.includes(v)) return;
    set({ myEmails: [...myEmails, v] });
    setEmail('');
  };
  return (
    <div className="settings-section">
      <h3>{t('dialogs.settings.myEmails')}</h3>
      <p className="muted section-desc">{t('dialogs.settings.myEmailsDesc')}</p>
      <div className="email-list">
        <AnimatePresence initial={false}>
          {myEmails.map((e) => (
            <motion.div
              key={e}
              className="email-chip"
              layout
              initial={{ opacity: 0, scale: 0.9 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.9 }}
            >
              <span className="mono">{e}</span>
              <button
                type="button"
                className="icon-btn small"
                aria-label={t('dialogs.settings.removeEmail', { email: e })}
                onClick={() => set({ myEmails: myEmails.filter((x) => x !== e) })}
              >
                <X size={12} />
              </button>
            </motion.div>
          ))}
        </AnimatePresence>
      </div>
      <form
        className="input-row"
        onSubmit={(e) => {
          e.preventDefault();
          add(email);
        }}
      >
        <input
          className="input"
          type="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          placeholder={t('dialogs.settings.emailPlaceholder')}
        />
        <button type="submit" className="btn" disabled={!email.trim()}>
          <Plus size={14} /> {t('dialogs.settings.add')}
        </button>
        <button
          type="button"
          className="btn ghost"
          onClick={async () => {
            const identity = await backend.globalIdentity().catch(() => null);
            if (identity?.email) add(identity.email);
            else notify.info(t('dialogs.settings.noIdentity'));
          }}
        >
          {t('dialogs.settings.myIdentity')}
        </button>
      </form>
    </div>
  );
}

/* ── À propos ────────────────────────────────────────────────────────────── */

/** Mises à jour : recherche à la demande, recherche automatique, préversions. */
function Updates() {
  const t = useT();
  const auto = useUpdates((s) => s.auto);
  const prerelease = useUpdates((s) => s.prerelease);
  const checking = useUpdates((s) => s.checking);
  const checked = useUpdates((s) => s.checked);
  const info = useUpdates((s) => s.info);
  const skipped = useUpdates((s) => s.skipped);
  const error = useUpdates((s) => s.error);
  const { check, set } = useUpdates.getState();
  return (
    <>
      <h3>{t('updates.title')}</h3>
      <Setting
        title={t('updates.settings.current', { version: __APP_VERSION__ })}
        desc={
          error
            ? describeError(error, t)
            : info
              ? t('updates.settings.available', { version: info.version })
              : checked
                ? t('updates.settings.upToDate')
                : ''
        }
      >
        <div className="row-gap">
          {info && (
            <button
              type="button"
              className="btn primary"
              onClick={() => useUi.getState().open({ kind: 'update' })}
            >
              <CircleArrowUp size={14} /> {t('updates.settings.show')}
            </button>
          )}
          <button type="button" className="btn" disabled={checking} onClick={() => void check()}>
            {checking ? <Spinner size={13} /> : <RefreshCw size={14} />}
            {t(checking ? 'updates.settings.checking' : 'updates.settings.check')}
          </button>
        </div>
      </Setting>
      <Setting title={t('updates.settings.auto')} desc={t('updates.settings.autoDesc')}>
        <Switch on={auto} onChange={(on) => set({ auto: on })} label={t('updates.settings.auto')} />
      </Setting>
      <Setting title={t('updates.settings.prerelease')} desc={t('updates.settings.prereleaseDesc')}>
        <Switch
          on={prerelease}
          onChange={(on) => {
            set({ prerelease: on });
            void check();
          }}
          label={t('updates.settings.prerelease')}
        />
      </Setting>
      {skipped && (
        <Setting title={t('updates.settings.skipped', { version: skipped })} desc="">
          <button
            type="button"
            className="btn"
            onClick={() => useUpdates.setState({ skipped: null })}
          >
            {t('updates.settings.unskip')}
          </button>
        </Setting>
      )}
    </>
  );
}

function About() {
  const t = useT();
  const releaseNotes = useOnboarding((s) => s.releaseNotes);
  return (
    <div className="settings-section about">
      <div className="about-head">
        <img src="/gitsune.svg" alt="" width={64} height={64} />
        <div>
          <div className="about-name">Gitsune</div>
          <div className="muted">{t('dialogs.settings.version', { version: __APP_VERSION__ })}</div>
          <div className="faint">{t('dialogs.settings.tagline')}</div>
        </div>
      </div>
      <Updates />
      <Setting title={t('notifications.logsTitle')} desc={t('notifications.logsDesc')}>
        <button
          type="button"
          className="btn"
          disabled={backend.kind === 'demo'}
          title={backend.kind === 'demo' ? t('notifications.logsDemo') : undefined}
          onClick={() => void openLogsFolder()}
        >
          <FolderOpen size={14} /> {t('notifications.openLogs')}
        </button>
      </Setting>
      <h3>{t('dialogs.settings.help')}</h3>
      <Setting title={t('dialogs.settings.help')} desc={t('dialogs.settings.helpDesc')}>
        <div className="about-help">
          <button type="button" className="btn" onClick={() => useHelp.getState().show()}>
            <CircleHelp size={14} /> {t('dialogs.settings.openHelp')}
          </button>
          <button type="button" className="btn" onClick={() => useHelp.getState().show('releases')}>
            <ScrollText size={14} /> {t('dialogs.settings.releaseNotes')}
          </button>
        </div>
      </Setting>
      <Setting
        title={t('dialogs.settings.releaseNotesOnUpdate')}
        desc={t('dialogs.settings.releaseNotesOnUpdateDesc')}
      >
        <Switch
          on={releaseNotes}
          onChange={(on) => useOnboarding.getState().setReleaseNotes(on)}
          label={t('dialogs.settings.releaseNotesOnUpdate')}
        />
      </Setting>
      <h3>{t('dialogs.settings.shortcuts')}</h3>
      <div className="shortcuts">
        {(Object.keys(SHORTCUTS) as ShortcutName[]).map((name) => (
          <div key={name} className="shortcut">
            <span>{t(`dialogs.settings.shortcut.${name}`)}</span>
            <ShortcutKeys name={name} />
          </div>
        ))}
      </div>
    </div>
  );
}

/**
 * Affichage allégé (sans flou, grandes ombres ni animations) : automatique, activé ou
 * désactivé ; la description dit ce qui a été détecté (rendu logiciel, session à
 * distance, ou carte graphique) et si l'affichage est allégé en ce moment.
 */
/**
 * Taille de toute l'interface, en % : celle du système (taille du texte de Windows ou de
 * GNOME) ou une valeur choisie. La glissière n'applique la valeur qu'au relâchement : sinon
 * l'interface grandit sous le pointeur et la glissière se dérobe pendant le geste.
 */
function UiScaleSetting() {
  const t = useT();
  const uiScale = useSettings((s) => s.uiScale);
  const set = useSettings((s) => s.set);
  const systemScale = useRenderEnv((s) => s.textScale);
  const systemPct = Math.round(systemScale * 100);
  const system = uiScale === 'system';
  // Valeur en cours de glissement (astuce React : un état local, le store n'est écrit
  // qu'une fois, au relâchement).
  const [draft, setDraft] = useState<number | null>(null);
  const value = draft ?? (system ? systemPct : uiScale);
  const commit = () => {
    if (draft === null) return;
    set({ uiScale: draft });
    setDraft(null);
  };
  const keys = `${shortcutText('zoomIn', t)} · ${shortcutText('zoomReset', t)}`;
  const desc = system
    ? t(isMac ? 'dialogs.settings.uiScaleSystemMac' : 'dialogs.settings.uiScaleSystemDesc', {
        pct: systemPct,
      })
    : t('dialogs.settings.uiScaleDesc', { keys });
  return (
    <Setting title={t('dialogs.settings.uiScale')} desc={desc}>
      <div className="ui-scale">
        <Segmented<'system' | 'custom'>
          value={system ? 'system' : 'custom'}
          onChange={(mode) => set({ uiScale: mode === 'system' ? 'system' : systemPct })}
          options={[
            { value: 'system', label: t('dialogs.settings.uiScaleSystem') },
            { value: 'custom', label: t('dialogs.settings.uiScaleCustom') },
          ]}
        />
        {!system && (
          <>
            <input
              className="range"
              type="range"
              min={UI_SCALE_MIN}
              max={UI_SCALE_MAX}
              step={5}
              value={value}
              aria-label={t('dialogs.settings.uiScale')}
              aria-valuetext={t('dialogs.settings.uiScaleValue', { pct: value })}
              onChange={(e) => setDraft(Number(e.target.value))}
              onPointerUp={commit}
              onKeyUp={commit}
              onBlur={commit}
            />
            <span className="ui-scale-value">
              {t('dialogs.settings.uiScaleValue', { pct: value })}
            </span>
            <button
              type="button"
              className="icon-btn small"
              title={t('dialogs.settings.reset')}
              aria-label={t('dialogs.settings.reset')}
              disabled={value === 100}
              onClick={() => set({ uiScale: 100 })}
            >
              <RotateCcw size={13} />
            </button>
          </>
        )}
      </div>
    </Setting>
  );
}

function LiteModeSetting() {
  const t = useT();
  const mode = useSettings((s) => s.liteMode);
  const set = useSettings((s) => s.set);
  const software = useRenderEnv((s) => s.software);
  const remote = useRenderEnv((s) => s.remote);
  const active = useLiteMode();
  const detected: MessageKey = remote
    ? 'dialogs.settings.liteRemote'
    : software
      ? 'dialogs.settings.liteSoftware'
      : 'dialogs.settings.liteGpu';
  const state: MessageKey = active
    ? 'dialogs.settings.liteActive'
    : 'dialogs.settings.liteInactive';
  return (
    <Setting
      title={t('dialogs.settings.liteMode')}
      desc={`${t('dialogs.settings.liteModeDesc')} ${t(detected)} ${t(state)}`}
    >
      <Segmented<LiteMode>
        value={mode}
        onChange={(liteMode) => set({ liteMode })}
        options={[
          { value: 'auto', label: t('dialogs.settings.liteAuto') },
          { value: 'on', label: t('dialogs.settings.liteOn') },
          { value: 'off', label: t('dialogs.settings.liteOff') },
        ]}
      />
    </Setting>
  );
}

/**
 * Moteur des transferts (clonage, fetch, partie fetch du pull) : libgit2 embarqué, ou le Git
 * externe (système ou distribution embarquée), plus rapide sur un gros dépôt. Le Git trouvé
 * est indiqué ; sans Git, le choix reste possible mais le moteur embarqué sert.
 */
function EngineSetting() {
  const t = useT();
  const engine = useSettings((s) => s.gitEngine);
  const set = useSettings((s) => s.set);
  const [info, setInfo] = useState<ExternalGitInfo | null>(null);
  useEffect(() => {
    let alive = true;
    backend.externalGitInfo().then(
      (i) => alive && setInfo(i),
      () => alive && setInfo({ available: false, path: null, version: null }),
    );
    return () => {
      alive = false;
    };
  }, []);
  const status = !info
    ? ''
    : info.available
      ? t('dialogs.settings.engineFound', {
          version: info.version ?? '',
          path: info.path ?? '',
        })
      : t('dialogs.settings.engineMissing');
  return (
    <Setting
      title={t('dialogs.settings.engine')}
      desc={`${t('dialogs.settings.engineDesc')}${status ? ` ${status}` : ''}`}
    >
      <Segmented<GitEngine>
        value={engine}
        onChange={(gitEngine) => set({ gitEngine })}
        options={[
          { value: 'embedded', label: t('dialogs.settings.engineEmbedded') },
          { value: 'external', label: t('dialogs.settings.engineExternal') },
        ]}
      />
    </Setting>
  );
}
