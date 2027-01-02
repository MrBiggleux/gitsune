/**
 * Liens profonds `gitsune://<action>?…` envoyés par les autres applications de la suite
 * (Baku) : ouvrir un dépôt, l'historique d'un fichier, un commit, le blame d'une ligne,
 * une branche, ou préremplir le message de commit. La Jump List de Windows (`jumpList.ts`)
 * s'en sert aussi : montrer un espace de travail, lancer une commande de la liste fermée
 * `GITSUNE_COMMANDS`. Analyse seule (testée) : l'exécution est dans `gitsuneLinkActions.ts`.
 *
 * Tout ce qui vient d'un lien est validé ici et borné en taille : chemin de dépôt absolu,
 * chemin de fichier relatif sans `..`, SHA hexadécimal, ligne entière, nom de branche
 * valide pour Git, message sans caractères de contrôle. Rien n'est jamais exécuté sans
 * passer par l'interface (confirmation pour une branche, aucun commit automatique).
 */

/** Action demandée par un lien, paramètres validés. */
export type GitsuneLink =
  | { action: 'open'; repo: string }
  | { action: 'history'; repo: string; path: string }
  | { action: 'commit'; repo: string; sha: string }
  | { action: 'blame'; repo: string; path: string; line?: number }
  | { action: 'branch'; repo: string; name: string; create: boolean }
  | { action: 'commit-message'; repo: string; message: string }
  | { action: 'workspace'; path: string }
  | { action: 'command'; command: GitsuneCommand };

export type GitsuneLinkAction = GitsuneLink['action'];

/**
 * Commandes qu'un lien peut lancer : chacune ouvre seulement un dialogue ou une vue, jamais
 * une opération sur un dépôt.
 */
export const GITSUNE_COMMANDS = ['open-folder', 'clone', 'init', 'my-work'] as const;
export type GitsuneCommand = (typeof GITSUNE_COMMANDS)[number];

/** Paramètre refusé (clé de traduction `links.deep.invalid.<code>`). */
export type GitsuneLinkError =
  'repo' | 'path' | 'sha' | 'line' | 'name' | 'message' | 'folder' | 'command' | 'network';

/** Lien reconnu (valide ou non), ou `null` : ce n'est pas un lien d'action de Gitsune. */
export type GitsuneLinkResult = { link: GitsuneLink } | { error: GitsuneLinkError } | null;

export const GITSUNE_ACTIONS: readonly GitsuneLinkAction[] = [
  'open',
  'history',
  'commit',
  'blame',
  'branch',
  'commit-message',
  'workspace',
  'command',
];

/** Longueur maximale d'un lien (le moteur refuse aussi au-delà, `links.rs`). */
export const MAX_LINK = 16_384;
const MAX_PATH = 1024;
const MAX_NAME = 250;
export const MAX_MESSAGE = 8000;
const MAX_LINE = 10_000_000;

// Caractères de contrôle (C0, DEL, C1), refusés dans les chemins et les noms.
// eslint-disable-next-line no-control-regex
const CONTROL = /[\u0000-\u001f\u007f-\u009f]/;

/** Chemin absolu de dépôt : `/…` (Unix), `C:\…` ou `C:/…`, `\\serveur\partage\…`. */
export function isAbsoluteRepo(path: string): boolean {
  if (!path || path.length > MAX_PATH || CONTROL.test(path)) return false;
  const absolute =
    path.startsWith('/') || /^[a-zA-Z]:[\\/]/.test(path) || /^\\\\[^\\/]+[\\/][^\\/]+/.test(path);
  // Pas de « .. » : le dépôt visé doit être lisible tel quel.
  return absolute && !path.split(/[\\/]/).includes('..');
}

/**
 * Dossier d'une autre machine : `\\serveur\partage\…` ou `//serveur/partage/…`. L'ouvrir
 * contacte ce serveur (sous Windows, avec l'identité de la session) : un lien ne le fait que
 * pour un dépôt que Gitsune connaît déjà.
 */
export function isNetworkPath(path: string): boolean {
  return /^[\\/]{2}[^\\/]/.test(path);
}

/** Même dossier, aux séparateurs, à la casse (Windows, macOS) et à la barre finale près. */
export function sameRepoPath(a: string, b: string): boolean {
  const normal = (p: string) => p.replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase();
  return a === b || normal(a) === normal(b);
}

/**
 * Chemin de fichier relatif au dépôt, séparateurs `/` : jamais absolu, jamais `..`, rien
 * hors du dépôt. `null` si le chemin est refusé.
 */
export function repoRelativePath(path: string): string | null {
  if (!path || path.length > MAX_PATH || CONTROL.test(path)) return null;
  const normal = path.replace(/\\/g, '/').replace(/^(\.\/)+/, '');
  if (!normal || normal.startsWith('/') || /^[a-zA-Z]:/.test(normal)) return null;
  const parts = normal.split('/');
  if (parts.some((p) => p === '..' || p === '.')) return null;
  return parts.filter(Boolean).join('/') || null;
}

/** Nom de branche acceptable (`git check-ref-format --branch`, version simple). */
export function isBranchName(name: string): boolean {
  if (!name || name.length > MAX_NAME || CONTROL.test(name) || /\s/.test(name)) return false;
  if (/[~^:?*[\\]/.test(name) || name.includes('..') || name.includes('@{')) return false;
  if (name === '@' || name.startsWith('-') || name === 'HEAD') return false;
  if (name.startsWith('/') || name.endsWith('/') || name.includes('//')) return false;
  if (name.endsWith('.') || name.endsWith('.lock')) return false;
  return !name.split('/').some((part) => part.startsWith('.'));
}

/** Message de commit : fins de ligne normalisées, caractères de contrôle retirés. */
export function cleanMessage(message: string): string | null {
  const text = message
    .replace(/\r\n?/g, '\n')
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u0008\u000b-\u001f\u007f-\u009f]/g, '')
    .trim();
  return text && text.length <= MAX_MESSAGE ? text : null;
}

/**
 * Analyse un lien `gitsune://<action>?<paramètres>` (aussi `gitsune:<action>?…`). Les
 * paramètres inconnus sont ignorés. `gitsune://open?repo=<url>` (une URL, pas un dossier)
 * reste un lien de clonage : `null`, pour `parseCloneLink`.
 */
export function parseGitsuneLink(text: string): GitsuneLinkResult {
  const value = text.trim();
  if (value.length > MAX_LINK || !/^gitsune:/i.test(value)) return null;
  const rest = value.slice('gitsune:'.length).replace(/^\/+/, '');
  const queryAt = rest.indexOf('?');
  const action = (queryAt >= 0 ? rest.slice(0, queryAt) : rest)
    .replace(/\/+$/, '')
    .toLowerCase() as GitsuneLinkAction;
  if (!GITSUNE_ACTIONS.includes(action)) return null;
  let params: URLSearchParams;
  try {
    params = new URLSearchParams(queryAt >= 0 ? rest.slice(queryAt + 1) : '');
  } catch {
    return { error: 'repo' };
  }
  const get = (name: string) => params.get(name) ?? '';

  // Actions sans dépôt.
  if (action === 'workspace') {
    const path = get('path').trim();
    return isAbsoluteRepo(path) ? { link: { action, path } } : { error: 'folder' };
  }
  if (action === 'command') {
    const command = get('id').trim().toLowerCase() as GitsuneCommand;
    return GITSUNE_COMMANDS.includes(command)
      ? { link: { action, command } }
      : { error: 'command' };
  }

  const repo = get('repo').trim();
  if (!isAbsoluteRepo(repo)) {
    // `open?repo=https://…` : clonage (liens d'avant les actions).
    if (action === 'open' && /^[a-z][\w+.-]*:\/\//i.test(repo)) return null;
    return { error: 'repo' };
  }

  switch (action) {
    case 'open':
      return { link: { action, repo } };
    case 'history': {
      const path = repoRelativePath(get('path'));
      return path ? { link: { action, repo, path } } : { error: 'path' };
    }
    case 'commit': {
      const sha = get('sha').trim().toLowerCase();
      return /^[0-9a-f]{4,64}$/.test(sha) ? { link: { action, repo, sha } } : { error: 'sha' };
    }
    case 'blame': {
      const path = repoRelativePath(get('path'));
      if (!path) return { error: 'path' };
      const raw = get('line').trim();
      if (!raw) return { link: { action, repo, path } };
      const line = /^\d{1,8}$/.test(raw) ? Number(raw) : NaN;
      if (!(line >= 1 && line <= MAX_LINE)) return { error: 'line' };
      return { link: { action, repo, path, line } };
    }
    case 'branch': {
      const name = get('name').trim();
      if (!isBranchName(name)) return { error: 'name' };
      const create = ['1', 'true', 'yes'].includes(get('create').trim().toLowerCase());
      return { link: { action, repo, name, create } };
    }
    case 'commit-message': {
      const message = cleanMessage(get('message'));
      return message ? { link: { action, repo, message } } : { error: 'message' };
    }
  }
}

/**
 * Lien `gitsune://<action>?<paramètres>`, paramètres encodés un à un (`%20` plutôt que `+`,
 * aucun espace ni guillemet : il passe tel quel sur une ligne de commande Windows).
 */
export function gitsuneLink(action: GitsuneLinkAction, params: Record<string, string>): string {
  const query = Object.entries(params)
    .map(([name, value]) => `${name}=${encodeURIComponent(value)}`)
    .join('&');
  return query ? `gitsune://${action}?${query}` : `gitsune://${action}`;
}
