/**
 * Commandes des blocs de code d'un README : shell d'après le langage du bloc, texte à
 * exécuter (invites `$ ` et `PS> ` retirées ; dans une session `console`, seules les lignes
 * de commande, pas leurs sorties) et valeurs à compléter (`<votre-jeton>`, `YOUR_TOKEN`).
 * Fonctions pures, testées dans `readmeCommands.test.ts`.
 */
import type { ShellKind, TerminalProfile } from './types';

/** Shell visé par un bloc (`posix` : sh, bash, zsh…). */
export type CommandShell = Exclude<ShellKind, 'none'>;

const LANGUAGES: Record<string, CommandShell> = {
  sh: 'posix',
  bash: 'posix',
  zsh: 'posix',
  shell: 'posix',
  console: 'posix',
  'shell-session': 'posix',
  shellsession: 'posix',
  terminal: 'posix',
  powershell: 'powershell',
  pwsh: 'powershell',
  ps: 'powershell',
  ps1: 'powershell',
  posh: 'powershell',
  cmd: 'cmd',
  bat: 'cmd',
  batch: 'cmd',
  dos: 'cmd',
};

/** Sessions copiées d'un terminal : les lignes sans invite sont des sorties. */
const SESSIONS = new Set(['console', 'shell-session', 'shellsession', 'terminal']);

/** Invite en tête de ligne : `$ `, `% `, `PS> `, `PS C:\dossier> `, `C:\dossier> `. */
const PROMPT = /^\s*(?:\$|%|PS(?: [^>\n]*)?>|[A-Za-z]:\\[^>\n]*>)\s?/;

export interface ReadmeCommand {
  shell: CommandShell;
  /** Texte à exécuter. */
  text: string;
  /** Valeurs à remplacer avant d'exécuter (une par forme, dans l'ordre). */
  placeholders: string[];
}

/** Shell d'un bloc d'après son langage ; `null` : pas un bloc de commandes. */
export function shellOf(language: string): CommandShell | null {
  return LANGUAGES[language.trim().toLowerCase()] ?? null;
}

/** Commande d'un bloc de code, ou `null` (autre langage, bloc vide). */
export function commandOf(language: string, code: string): ReadmeCommand | null {
  const shell = shellOf(language);
  if (!shell) return null;
  const session = SESSIONS.has(language.trim().toLowerCase());
  const lines = code.replace(/\r\n?/g, '\n').split('\n');
  const kept = session
    ? lines.filter((line) => PROMPT.test(line)).map((line) => line.replace(PROMPT, ''))
    : lines.map((line) => line.replace(PROMPT, ''));
  const text = kept.join('\n').trim();
  return text ? { shell, text, placeholders: placeholdersIn(text) } : null;
}

/**
 * Valeurs à compléter : `<votre-jeton>` (mais pas `<<EOF` ni une redirection `< fichier`),
 * `YOUR_TOKEN`, `{{nom}}`, `[your-key]`.
 */
export function placeholdersIn(text: string): string[] {
  const found = [
    ...text.matchAll(/(?<![<\w])<([A-Za-zÀ-ÿ][\w À-ÿ.-]*)>(?!>)/g),
    ...text.matchAll(/\b(?:YOUR|VOTRE|TON|MY)_[A-Z0-9_]+\b/g),
    ...text.matchAll(/\{\{\s*[\w.-]+\s*\}\}/g),
    ...text.matchAll(/\[(?:your|votre|my)[\w -]*\]/gi),
  ].map((m) => m[0]);
  return [...new Set(found)];
}

/**
 * Terminaux capables d'exécuter le bloc (ceux qui lancent un script), ceux du bon shell
 * d'abord ; les autres restent proposés (une commande `npm ci` marche partout).
 */
export function profilesFor(profiles: TerminalProfile[], shell: CommandShell) {
  const runnable = profiles.filter((p) => p.shell !== 'none');
  return [
    ...runnable.filter((p) => p.shell === shell),
    ...runnable.filter((p) => p.shell !== shell),
  ];
}
