// Aide intégrée : sujets, blocs de contenu, et textes par langue (`fr.ts`, `en.ts`, `sr.ts`).
//
// Le contenu est des données : chaque langue fournit tous les sujets (TypeScript le
// vérifie). Dans les textes, `code`, **gras** et [lien](#sujet) sont mis en forme, et
// `{key:palette}` devient le raccourci du système (`lib/shortcuts.ts` : Ctrl+K, ⌘K…).

/** Sujets, dans l'ordre du sommaire (groupe par groupe) et des boutons « suivant ». */
export const HELP_TOPICS = [
  'start',
  'graph',
  'changes',
  'branches',
  'conflicts',
  'history',
  'assistant',
  'remotes',
  'accounts',
  'pullRequests',
  'security',
  'flow',
  'repoSettings',
  'hooks',
  'ai',
  'assist',
  'files',
  'tools',
  'settings',
  'shortcuts',
  'releases',
] as const;

export type HelpTopicId = (typeof HELP_TOPICS)[number];

/** Parties du sommaire. */
export const HELP_GROUPS = ['use', 'collaborate', 'configure', 'reference'] as const;
export type HelpGroup = (typeof HELP_GROUPS)[number];

/** Partie du sommaire de chaque sujet : le travail courant, l'équipe, les réglages, les repères. */
export const TOPIC_GROUP: Record<HelpTopicId, HelpGroup> = {
  start: 'use',
  graph: 'use',
  changes: 'use',
  branches: 'use',
  conflicts: 'use',
  history: 'use',
  remotes: 'collaborate',
  accounts: 'collaborate',
  pullRequests: 'collaborate',
  security: 'collaborate',
  flow: 'collaborate',
  repoSettings: 'configure',
  hooks: 'configure',
  ai: 'configure',
  assist: 'configure',
  assistant: 'use',
  files: 'configure',
  tools: 'configure',
  settings: 'configure',
  shortcuts: 'reference',
  releases: 'reference',
};

export type HelpBlock =
  | { type: 'p'; text: string }
  /** Intertitre. */
  | { type: 'h'; text: string }
  | { type: 'list'; items: string[] }
  /** Étapes numérotées. */
  | { type: 'steps'; items: string[] }
  /** Extrait à copier ; `title` : fichier ou contexte (« Terminal », « .gitattributes »). */
  | { type: 'code'; code: string; title?: string }
  /** Encadré : conseil ou mise en garde. */
  | { type: 'tip'; text: string }
  | { type: 'table'; head: string[]; rows: string[][] }
  /** Tableau des raccourcis clavier, construit depuis `lib/shortcuts.ts`. */
  | { type: 'shortcuts' }
  /** Notes de version, lues dans CHANGELOG.md (voir `lib/releaseNotes.ts`). */
  | { type: 'releases' };

export interface HelpTopicContent {
  title: string;
  /** Une phrase, sous le titre et en infobulle dans le sommaire. */
  summary: string;
  /** Mots-clés supplémentaires pour la recherche. */
  keywords?: string;
  blocks: HelpBlock[];
}

export interface HelpContent {
  title: string;
  search: string;
  noResults: string;
  groups: Record<HelpGroup, string>;
  copy: string;
  copied: string;
  /** Tableau des raccourcis : en-têtes, et gestes sans raccourci déclaré. */
  shortcuts: {
    head: [string, string];
    extra: [string, string][];
  };
  topics: Record<HelpTopicId, HelpTopicContent>;
  /** Notes de version (CHANGELOG.md en français, traductions dans `help/changelog/`). */
  releases: {
    installed: string;
    isNew: string;
    /** Note sous le titre, éventuellement vide. */
    note: string;
    /** Sous une version pas encore traduite (affichée en français) ; vide en français. */
    untranslated: string;
    empty: string;
    /** Titres des sections du changelog, par emoji de section (`✨`, `🐛`…). */
    sections: Record<string, string>;
  };
  /** Nouveautés affichées après une mise à jour (pied de la fenêtre). */
  whatsNew: {
    /** Titre de la fenêtre : « Nouveautés de Gitsune {version} ». */
    title: string;
    /** Rappel à gauche des boutons. */
    hint: string;
    close: string;
    closeForever: string;
    /** Infobulles des deux boutons. */
    closeTitle: string;
    closeForeverTitle: string;
  };
}
