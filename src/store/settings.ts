import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { systemLanguage, type Language } from '../i18n/languages';
import type { MergeToolConfig, GitEngine, ScriptOptions, ScriptScan } from '../lib/types';
import { DEFAULT_LOCAL_URL, DEFAULT_MODELS, type AiProvider, type AiService } from '../lib/assist';
import type { IssueTracker } from '../lib/links';
import type { TagSort } from '../lib/refSort';
import type { SidebarSection } from '../lib/sidebarSections';
import { defaultSpellLanguages, type SpellLanguage } from '../lib/spell/languages';
import type { LiteMode } from '../lib/renderMode';
import { DEFAULT_THEMES } from '../lib/themes';

export type ThemeMode = 'system' | 'dark' | 'light';
/** Place des onglets : barre en haut, ou panneau vertical à gauche. */
export type TabsPosition = 'top' | 'side';
/** Panneau des détails d'un dépôt : à droite (colonne) ou en bas (sous le graphe, avec le diff). */
export type DetailsPosition = 'right' | 'bottom';

export type Density = 'compact' | 'normal' | 'comfortable';

/** Polices de l'interface et du code (diffs, conflits). */
export const CODE_FONTS = {
  system: 'ui-monospace, "Cascadia Code", "SF Mono", Menlo, Consolas, "Liberation Mono", monospace',
  jetbrains: '"JetBrains Mono", ui-monospace, monospace',
  fira: '"Fira Code", ui-monospace, monospace',
};
export type CodeFont = keyof typeof CODE_FONTS;

/**
 * Taille de l'interface : pourcentage choisi, ou `system` (taille du texte demandée au
 * système : Windows, GNOME ; 100 % sur macOS). Appliquée par le zoom de la vue web.
 */
export type UiScale = 'system' | number;
/** Bornes de la taille choisie, en %. */
export const UI_SCALE_MIN = 50;
export const UI_SCALE_MAX = 250;
/** Paliers des raccourcis Ctrl+ / Ctrl− (comme les navigateurs). */
export const UI_SCALE_STEPS = [50, 67, 75, 80, 90, 100, 110, 125, 150, 175, 200, 250];

/** Palier suivant (`dir` 1) ou précédent (−1) d'une taille, bornée aux extrêmes. */
export function nextUiScale(current: number, dir: 1 | -1): number {
  const steps = dir > 0 ? UI_SCALE_STEPS : [...UI_SCALE_STEPS].reverse();
  return steps.find((s) => (dir > 0 ? s > current : s < current)) ?? steps[steps.length - 1];
}

/** Hauteur d'une ligne du graphe, en px, selon la densité. */
/** Scripts cherchés par défaut : package.json et fichiers de script de la racine du dépôt. */
export const DEFAULT_SCRIPT_SCAN: ScriptScan = { subfolders: false, files: true };

/** Où chercher les scripts du dépôt `path` (ses paramètres, sinon le choix par défaut). */
export const scriptScanFor = (path: string): ScriptScan =>
  useSettings.getState().scriptScans[path] ?? DEFAULT_SCRIPT_SCAN;

export const ROW_HEIGHTS: Record<Density, number> = { compact: 24, normal: 30, comfortable: 36 };

export interface SettingsState {
  /** Langue de l'interface (par défaut : celle du système si disponible, sinon l'anglais). */
  language: Language;
  theme: ThemeMode;
  darkTheme: string;
  lightTheme: string;
  /** Couleur d'accent personnalisée (vide : celle du thème). */
  accent: string;
  /**
   * Thème à contraste élevé quand le système en demande un (macOS « Augmenter le
   * contraste », contraste élevé de Windows…), à la place du thème choisi.
   */
  systemContrast: boolean;
  /** Taille de toute l'interface (zoom), en % ou celle du système. */
  uiScale: UiScale;
  density: Density;
  codeFont: CodeFont;
  codeSize: number;
  /** Branche courante affichée dans chaque onglet (sinon dans son infobulle seulement). */
  tabBranches: boolean;
  /** Onglets en haut, ou dans un panneau sur le côté gauche (comme les onglets verticaux). */
  tabsPosition: TabsPosition;
  /** Panneau des détails (commit, modifications en cours) : à droite ou en bas. */
  detailsPosition: DetailsPosition;
  /** Animations de l'interface (désactivées aussi si le système le demande). */
  animations: boolean;
  /**
   * Affichage allégé (sans flou, grandes ombres ni animations) : automatique sans carte
   * graphique ou à distance (lib/renderMode.ts), toujours, ou jamais.
   */
  liteMode: LiteMode;
  /** Tirer en rebasant plutôt qu'en fusionnant. */
  /**
   * Moteur des transferts : libgit2 embarqué, ou le Git externe (système ou distribution
   * embarquée) pour cloner et récupérer plus vite sur un gros dépôt.
   */
  gitEngine: GitEngine;
  pullRebase: boolean;
  /** Pull et push récupèrent aussi tous les remotes : branches et badges toujours à jour. */
  fetchOnSync: boolean;
  /**
   * Co-auteurs IA ajoutés à la liste de la zone de commit, « Nom <adresse> » (Codex,
   * Gemini…) ; Claude, GitHub Copilot et Cursor y sont d'office (`lib/coAuthors.ts`).
   */
  aiCoAuthors: string[];
  /** Un dépôt ouvert dans un nouvel onglet (clonage compris) s'affiche sur son README. */
  readmeOnOpen: boolean;
  /** Vérifier toutes les 10 minutes les relectures demandées (badge et notification). */
  reviewWatch: boolean;
  /** Récupérer les remotes à l'ouverture d'un dépôt et toutes les N minutes (0 : jamais). */
  autoFetchMinutes: number;
  /** Fetch automatique aussi pour les onglets en arrière-plan (badges « à tirer »). */
  backgroundFetch: boolean;
  showStashesInGraph: boolean;
  /** Dates relatives (« il y a 3 h ») ou absolues. */
  relativeDates: boolean;
  /** Dossier de clonage par défaut (vide : celui proposé par le système). */
  cloneDir: string;
  /** Dialogue de clonage prérempli avec l'URL de dépôt du presse-papier (comme TortoiseGit). */
  cloneFromClipboard: boolean;
  /** Liens de clonage (x-github-client:, git-client:, git:…) ouverts par Gitsune. */
  linkHandlers: boolean;
  /** Dépôts, espaces de travail et tâches dans la Jump List (Windows) ou le menu du Dock (macOS). */
  jumpList: boolean;
  /** Commande du terminal (`{path}` : dossier du dépôt) ; vide : terminal du système. */
  terminalCommand: string;
  /**
   * Terminal ouvert par le bouton et le raccourci du terminal : un profil détecté (PowerShell 7,
   * Visual Studio…) ; vide : le terminal par défaut (`terminalCommand`, sinon le système).
   */
  terminalProfile: string;
  /** Profil où s'exécutent les scripts de package.json, par dépôt (absent : comme le terminal). */
  scriptProfiles: Record<string, string>;
  /** Où chercher les scripts, par dépôt (absent : `DEFAULT_SCRIPT_SCAN`). */
  scriptScans: Record<string, ScriptScan>;
  /**
   * Options des scripts trouvés, par dépôt puis par script (`scriptKey` de lib/run.ts) :
   * masqué, exécuté en administrateur. Absent : aucune option.
   */
  scriptOptions: Record<string, Record<string, ScriptOptions>>;
  /** Adresses comptées comme « moi » dans les statistiques de l'accueil. */
  myEmails: string[];
  /** Diff : côte à côte ou unifié, lignes de contexte, fichier entier, espaces. */
  diffMode: 'unified' | 'split';
  /** Longues lignes du diff (et de la revue de PR) renvoyées à la ligne plutôt que coupées. */
  diffWrap: boolean;
  diffContext: number;
  diffWholeFile: boolean;
  ignoreWhitespace: boolean;
  showWhitespace: boolean;
  syntaxHighlight: boolean;
  /**
   * Avatars Gravatar pour les adresses sans compte chez l'hébergeur (envoie un hachage des
   * adresses à gravatar.com : désactivé par défaut).
   */
  gravatar: boolean;
  /** Références de tickets en liens, d'après l'hébergeur du dépôt (#12, AB#34, !5…). */
  autoIssueLinks: boolean;
  /** Règles de suivi de tickets ajoutées (Jira, Linear…). */
  issueTrackers: IssueTracker[];
  /** Tri des tags dans la barre latérale. */
  tagSort: TagSort;
  /** Sections masquées de la barre latérale (ni dessinées, ni lues). */
  sidebarHidden: SidebarSection[];
  /** Fichiers modifiés : liste à plat ou arborescence. */
  fileView: 'list' | 'tree';
  /** Icônes colorées selon le type de fichier dans les listes de fichiers. */
  fileIcons: boolean;
  /** Colonne « Issues » du graphe (issues citées dans les messages de commit). */
  graphIssues: boolean;
  /**
   * Lignes ajoutées et supprimées par fichier (détail d'un commit, modifications en cours).
   * Désactivé par défaut : les compter oblige à lire les deux versions de chaque fichier.
   */
  lineCounts: boolean;
  /**
   * Marque des branches distantes déjà fusionnées (classique, squash, rebase), à nettoyer.
   * Désactivé par défaut : l'analyse compare les modifications de chaque branche distante.
   */
  remoteMergeMarks: boolean;
  /** Outil de fusion externe pour les conflits (`null` : aucun). */
  mergeTool: (MergeToolConfig & { id: string; name: string }) | null;
  /**
   * Fonctions IA affichées (aides, éditeurs des fichiers d'assistants), désactivées par défaut :
   * tant qu'elles le sont, rien de ce qui touche à l'IA n'apparaît dans Gitsune.
   */
  aiEnabled: boolean;
  /** Fournisseur des aides IA. */
  aiProvider: AiProvider;
  /** Modèle choisi pour chaque fournisseur (garde le choix en passant de l'un à l'autre). */
  aiModels: Partial<Record<AiService, string>>;
  /** Adresse de l'API du modèle local (LM Studio, Ollama…). */
  aiLocalUrl: string;
  /** Adresse du point d'accès compatible OpenAI (sa clé est au trousseau). */
  aiCompatibleUrl: string;
  /**
   * Serveur MCP de Gitsune (`gitsune --mcp`) : les assistants de code consultent les dépôts
   * connus, en lecture seule. Désactivé par défaut (et coupé avec les fonctions IA).
   */
  mcpServer: boolean;
  /**
   * Outils d'écriture du serveur MCP (branche, extraction, commit, remise, récupération,
   * pull, push) : chaque demande est confirmée dans Gitsune. Désactivés par défaut.
   */
  mcpWriteTools: boolean;
  /** Vérification orthographique des messages de commit (dictionnaires embarqués). */
  spellCheck: boolean;
  /** Langues vérifiées : un mot est correct s'il l'est dans l'une d'elles. */
  spellLanguages: SpellLanguage[];
  /** Dictionnaire personnel (noms de projets, jargon…). */
  spellWords: string[];
  set: (patch: Partial<Omit<SettingsState, 'set'>>) => void;
}

export const useSettings = create<SettingsState>()(
  persist(
    (set) => ({
      language: systemLanguage(),
      theme: 'system',
      systemContrast: true,
      darkTheme: DEFAULT_THEMES.dark,
      lightTheme: DEFAULT_THEMES.light,
      accent: '',
      uiScale: 100,
      density: 'normal',
      codeFont: 'system',
      codeSize: 12.5,
      tabBranches: true,
      tabsPosition: 'top',
      detailsPosition: 'right',
      animations: true,
      liteMode: 'auto',
      gitEngine: 'embedded',
      pullRebase: false,
      fetchOnSync: false,
      aiCoAuthors: [],
      readmeOnOpen: true,
      reviewWatch: true,
      autoFetchMinutes: 10,
      backgroundFetch: true,
      showStashesInGraph: true,
      relativeDates: true,
      cloneDir: '',
      cloneFromClipboard: true,
      linkHandlers: true,
      jumpList: true,
      terminalCommand: '',
      terminalProfile: '',
      scriptProfiles: {},
      scriptScans: {},
      scriptOptions: {},
      myEmails: [],
      diffMode: 'unified',
      diffWrap: true,
      diffContext: 3,
      diffWholeFile: false,
      ignoreWhitespace: false,
      showWhitespace: false,
      syntaxHighlight: true,
      fileView: 'list',
      fileIcons: true,
      graphIssues: true,
      lineCounts: false,
      remoteMergeMarks: false,
      mergeTool: null,
      aiEnabled: false,
      aiProvider: 'anthropic',
      aiModels: { ...DEFAULT_MODELS },
      aiLocalUrl: DEFAULT_LOCAL_URL,
      aiCompatibleUrl: '',
      mcpServer: false,
      mcpWriteTools: false,
      spellCheck: true,
      spellLanguages: defaultSpellLanguages(systemLanguage()),
      spellWords: [],
      tagSort: 'version',
      sidebarHidden: [],
      autoIssueLinks: true,
      issueTrackers: [],
      gravatar: false,
      set: (patch) => set(patch),
    }),
    {
      name: 'gitsune.settings',
      version: 2,
      // v1 (versions de développement de la 0.4.0) : fournisseur « off » au lieu de
      // l'interrupteur des fonctions IA.
      migrate: (state, version) => {
        const old = state as Record<string, unknown>;
        if (version < 2 && old.aiProvider === 'off') old.aiProvider = 'anthropic';
        return old as unknown as SettingsState;
      },
    },
  ),
);
