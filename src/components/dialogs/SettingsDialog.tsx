import { AnimatePresence, motion } from 'motion/react';
import {
  BarChart3,
  Check,
  GitBranch,
  Info,
  Monitor,
  Moon,
  Palette,
  Plus,
  RotateCcw,
  Settings,
  Sun,
  X,
} from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { backend } from '../../lib/backend';
import { THEMES, type ThemeInfo } from '../../lib/themes';
import { useThemeKind } from '../../hooks/useTheme';
import {
  CODE_FONTS,
  useSettings,
  type CodeFont,
  type Density,
  type ThemeMode,
} from '../../store/settings';
import { notify } from '../../store/toasts';
import { Kbd, Modal, Segmented, Setting, Switch } from '../ui';
import type { DialogProps } from './Dialogs';
import { FolderInput } from './SimpleDialogs';

type Section = 'appearance' | 'git' | 'stats' | 'about';

const SECTIONS: { id: Section; label: string; icon: ReactNode }[] = [
  { id: 'appearance', label: 'Apparence', icon: <Palette size={16} /> },
  { id: 'git', label: 'Git', icon: <GitBranch size={16} /> },
  { id: 'stats', label: 'Statistiques', icon: <BarChart3 size={16} /> },
  { id: 'about', label: 'À propos', icon: <Info size={16} /> },
];

export function SettingsDialog({ open, onClose }: DialogProps<'settings'>) {
  const [section, setSection] = useState<Section>('appearance');
  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Réglages"
      icon={<Settings size={18} />}
      width={860}
      className="settings-dialog"
    >
      <div className="settings-layout">
        <nav className="settings-nav">
          {SECTIONS.map((s) => (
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
              <span>{s.label}</span>
            </button>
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
              {section === 'git' && <GitSettings />}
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
  const s = useSettings();
  const kind = useThemeKind();
  const dark = THEMES.filter((t) => t.kind === 'dark');
  const light = THEMES.filter((t) => t.kind === 'light');

  return (
    <div className="settings-section">
      <h3>Thème</h3>
      <Setting title="Mode" desc="Le mode Système suit le réglage clair/sombre de l’OS.">
        <Segmented<ThemeMode>
          value={s.theme}
          onChange={(theme) => s.set({ theme })}
          options={[
            {
              value: 'system',
              label: (
                <>
                  <Monitor size={13} /> Système
                </>
              ),
            },
            {
              value: 'dark',
              label: (
                <>
                  <Moon size={13} /> Sombre
                </>
              ),
            },
            {
              value: 'light',
              label: (
                <>
                  <Sun size={13} /> Clair
                </>
              ),
            },
          ]}
        />
      </Setting>
      <div className="theme-family">
        <div className="theme-family-title">
          <Moon size={13} /> Thèmes sombres
          {kind === 'dark' && <span className="badge accent">affiché</span>}
        </div>
        <div className="theme-grid">
          {dark.map((t) => (
            <ThemeCard
              key={t.id}
              theme={t}
              selected={s.darkTheme === t.id}
              onSelect={() =>
                s.set({ darkTheme: t.id, ...(s.theme === 'light' && { theme: 'dark' }) })
              }
            />
          ))}
        </div>
      </div>
      <div className="theme-family">
        <div className="theme-family-title">
          <Sun size={13} /> Thèmes clairs
          {kind === 'light' && <span className="badge accent">affiché</span>}
        </div>
        <div className="theme-grid">
          {light.map((t) => (
            <ThemeCard
              key={t.id}
              theme={t}
              selected={s.lightTheme === t.id}
              onSelect={() =>
                s.set({ lightTheme: t.id, ...(s.theme === 'dark' && { theme: 'light' }) })
              }
            />
          ))}
        </div>
      </div>

      <Setting title="Couleur d’accent" desc="Boutons, sélection, focus.">
        <div className="accent-swatches">
          <button
            type="button"
            className={`swatch theme-accent${!s.accent ? ' selected' : ''}`}
            title="Celle du thème"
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
          <label className="swatch custom" title="Couleur personnalisée">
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
              title="Réinitialiser"
              onClick={() => s.set({ accent: '' })}
            >
              <RotateCcw size={13} />
            </button>
          )}
        </div>
      </Setting>

      <h3>Affichage</h3>
      <Setting title="Densité" desc="Hauteur des lignes du graphe et des listes.">
        <Segmented<Density>
          value={s.density}
          onChange={(density) => s.set({ density })}
          options={[
            { value: 'compact', label: 'Compacte' },
            { value: 'normal', label: 'Normale' },
            { value: 'comfortable', label: 'Aérée' },
          ]}
        />
      </Setting>
      <Setting title="Police du code" desc="Différences, conflits, identifiants.">
        <select
          className="select settings-select"
          value={s.codeFont}
          onChange={(e) => s.set({ codeFont: e.target.value as CodeFont })}
        >
          <option value="system">Système (monospace)</option>
          <option value="jetbrains">JetBrains Mono</option>
          <option value="fira">Fira Code</option>
        </select>
      </Setting>
      <Setting title="Taille du code" desc={`${s.codeSize} px`}>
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
        title="Animations"
        desc="Transitions de l’interface (désactivées aussi si le système réduit les animations)."
      >
        <Switch on={s.animations} onChange={(animations) => s.set({ animations })} />
      </Setting>
      <Setting title="Dates relatives" desc="« il y a 3 heures » plutôt que la date complète.">
        <Switch on={s.relativeDates} onChange={(relativeDates) => s.set({ relativeDates })} />
      </Setting>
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
        {theme.name}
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

/* ── Git ─────────────────────────────────────────────────────────────────── */

function GitSettings() {
  const s = useSettings();
  return (
    <div className="settings-section">
      <h3>Synchronisation</h3>
      <Setting
        title="Tirer en rebasant"
        desc="Rejoue vos commits locaux sur la branche distante plutôt que de créer un commit de fusion."
      >
        <Switch on={s.pullRebase} onChange={(pullRebase) => s.set({ pullRebase })} />
      </Setting>
      <Setting
        title="Récupération automatique"
        desc="Récupère les remotes à l’ouverture d’un dépôt puis à intervalle régulier."
      >
        <Segmented<string>
          value={String(s.autoFetchMinutes)}
          onChange={(v) => s.set({ autoFetchMinutes: Number(v) })}
          options={[
            { value: '0', label: 'Jamais' },
            { value: '5', label: '5 min' },
            { value: '10', label: '10 min' },
            { value: '30', label: '30 min' },
          ]}
        />
      </Setting>
      <h3>Graphe</h3>
      <Setting title="Remises dans le graphe" desc="Affiche les stash comme des commits à part.">
        <Switch
          on={s.showStashesInGraph}
          onChange={(showStashesInGraph) => s.set({ showStashesInGraph })}
        />
      </Setting>
      <h3>Clonage</h3>
      <div className="setting column">
        <div>
          <div>Dossier de clonage par défaut</div>
          <div className="desc">
            Vide : ~/source ou ~/Projects s’il existe, sinon le dossier personnel.
          </div>
        </div>
        <FolderInput
          value={s.cloneDir}
          onChange={(cloneDir) => s.set({ cloneDir })}
          title="Dossier de clonage par défaut"
          placeholder="Automatique"
        />
      </div>
    </div>
  );
}

/* ── Statistiques ────────────────────────────────────────────────────────── */

function Stats() {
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
      <h3>Mes adresses</h3>
      <p className="muted section-desc">
        Les commits signés avec ces adresses comptent comme les vôtres dans l’activité de l’accueil
        (tous les commits sont comptés si la liste est vide).
      </p>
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
                aria-label={`Retirer ${e}`}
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
          placeholder="prenom.nom@exemple.com"
        />
        <button type="submit" className="btn" disabled={!email.trim()}>
          <Plus size={14} /> Ajouter
        </button>
        <button
          type="button"
          className="btn ghost"
          onClick={async () => {
            const identity = await backend.globalIdentity().catch(() => null);
            if (identity?.email) add(identity.email);
            else notify.info('Aucune adresse dans la configuration Git globale (user.email)');
          }}
        >
          Mon identité Git
        </button>
      </form>
    </div>
  );
}

/* ── À propos ────────────────────────────────────────────────────────────── */

const SHORTCUTS: [string, string][] = [
  ['Ctrl K', 'Palette de commandes'],
  ['Ctrl O', 'Ouvrir un dépôt'],
  ['Ctrl Maj O', 'Cloner un dépôt'],
  ['Ctrl W', 'Fermer l’onglet'],
  ['Ctrl Tab', 'Onglet suivant (Maj : précédent)'],
  ['Ctrl 1…9', 'Aller à l’onglet n (9 : le dernier)'],
  ['Ctrl ,', 'Réglages'],
  ['Ctrl Maj H', 'Accueil'],
  ['Ctrl Entrée', 'Valider le commit'],
];

function About() {
  return (
    <div className="settings-section about">
      <div className="about-head">
        <img src="/gitsune.svg" alt="" width={64} height={64} />
        <div>
          <div className="about-name">Gitsune</div>
          <div className="muted">Version 0.1.0 · licence MIT</div>
          <div className="faint">
            Client Git de bureau — moteur libgit2 embarqué, rien d’autre à installer.
          </div>
        </div>
      </div>
      <h3>Raccourcis clavier</h3>
      <div className="shortcuts">
        {SHORTCUTS.map(([keys, label]) => (
          <div key={keys} className="shortcut">
            <span>{label}</span>
            <span className="shortcut-keys">
              {keys.split(' ').map((k) => (
                <Kbd key={k}>{k}</Kbd>
              ))}
            </span>
          </div>
        ))}
      </div>
      <p className="faint about-note">Sur macOS, Ctrl correspond à ⌘.</p>
    </div>
  );
}
