/**
 * Terminaux et commandes : libellés des profils, profil des scripts d'un dépôt, et
 * exécution (scripts de package.json, fichiers de script, commandes personnalisées). Le
 * moteur ne lance que ce qu'il a lui-même lu ou fait approuver (confirmation native) :
 * l'interface ne donne qu'un dossier et un nom de script, un chemin de fichier ou un
 * identifiant de commande.
 */
import { t, type Translate } from '../i18n';
import { useRun } from '../store/run';
import { useSettings } from '../store/settings';
import { attempt, notify } from '../store/toasts';
import { backend } from './backend';
import type {
  CustomCommand,
  RepoScripts,
  ScriptKind,
  ScriptOptions,
  TerminalProfile,
} from './types';

/** Libellé d'un profil (« PowerShell 7 », « Developer PowerShell · VS Professional 2026 »…). */
export const profileLabel = (profile: TerminalProfile, tr: Translate = t) =>
  tr(`run.tools.${profile.tool}`, {
    // « Visual Studio Professional 2026 » → « VS Professional 2026 » (menus étroits).
    detail: (profile.detail ?? '').replace(/^Visual Studio\b/, 'VS'),
  });

/** Le profil sait exécuter un script (PowerShell, cmd, sh). */
export const runsScripts = (profile: TerminalProfile) => profile.shell !== 'none';

/** Libellé du profil `id` parmi `profiles` (`null` : profil absent ou non précisé). */
export function profileName(id: string | null, profiles: TerminalProfile[] | null, tr?: Translate) {
  const profile = id ? profiles?.find((p) => p.id === id) : undefined;
  return profile ? profileLabel(profile, tr) : null;
}

/**
 * Profil où s'exécutent les scripts (package.json, fichiers) du dépôt : son choix (paramètres du
 * dépôt), sinon le terminal choisi dans les Réglages s'il exécute des scripts ; `null` :
 * shell par défaut (PowerShell sous Windows, le terminal trouvé ailleurs).
 */
export function scriptProfileFor(path: string, profiles: TerminalProfile[]): string | null {
  const { scriptProfiles, terminalProfile } = useSettings.getState();
  const wanted = scriptProfiles[path] ?? terminalProfile;
  const profile = profiles.find((p) => p.id === wanted);
  return profile && runsScripts(profile) ? profile.id : null;
}

/** Clé des options d'un script de package.json (dossier, nom). */
export const packageScriptKey = (dir: string, name: string) => `package:${dir}:${name}`;

/** Clé des options d'un fichier de script (chemin relatif au dépôt). */
export const scriptFileKey = (file: string) => `file:${file}`;

const NO_OPTIONS: ScriptOptions = {};

/** Options du script `key` du dépôt `path` (masqué, administrateur). */
export const scriptOptionsFor = (path: string, key: string): ScriptOptions =>
  useSettings.getState().scriptOptions[path]?.[key] ?? NO_OPTIONS;

/**
 * Change les options du script `key` du dépôt `path`. Une option désactivée est retirée, un
 * script sans option aussi, puis le dépôt sans script (réglages exportés plus courts).
 */
export function setScriptOptions(path: string, key: string, patch: ScriptOptions) {
  const all = useSettings.getState().scriptOptions;
  const merged = { ...all[path]?.[key], ...patch };
  const options: ScriptOptions = {};
  if (merged.hidden) options.hidden = true;
  if (merged.admin) options.admin = true;
  const repo = { ...all[path] };
  if (Object.keys(options).length) repo[key] = options;
  else delete repo[key];
  const next = { ...all };
  if (Object.keys(repo).length) next[path] = repo;
  else delete next[path];
  useSettings.getState().set({ scriptOptions: next });
}

/**
 * Scripts du dépôt proposés dans le menu Commandes et la palette : sans ceux que ses
 * `options` (réglage `scriptOptions` du dépôt) masquent ; un package.json dont tous les
 * scripts le sont disparaît.
 */
export function visibleScripts(
  scripts: RepoScripts,
  options: Record<string, ScriptOptions> | undefined,
): RepoScripts {
  if (!options) return scripts;
  return {
    ...scripts,
    packages: scripts.packages
      .map((p) => ({
        ...p,
        scripts: p.scripts.filter((s) => !options[packageScriptKey(p.dir, s.name)]?.hidden),
      }))
      .filter((p) => p.scripts.length > 0),
    files: scripts.files.filter((f) => !options[scriptFileKey(f.path)]?.hidden),
  };
}

/**
 * Lance `run` avec le profil des scripts du dépôt et l'élévation du script `key` ; `false` du
 * moteur : refusé à la confirmation.
 */
async function runScript(
  path: string,
  key: string,
  name: string,
  run: (profile: string | null, admin: boolean) => Promise<boolean>,
) {
  const profiles = await useRun
    .getState()
    .loadProfiles()
    .catch(() => []);
  const admin = scriptOptionsFor(path, key).admin ?? false;
  const ok = await attempt(t('run.failed', { name }), () =>
    run(scriptProfileFor(path, profiles), admin),
  );
  if (ok === false)
    notify.error(t('run.failed', { name }), { code: 'programNotApproved', subject: name });
}

/**
 * Exécute le script `name` du package.json du dossier `dir` (vide : la racine) dans un
 * terminal ouvert dans ce dossier (autorisé une fois par le moteur), en administrateur si
 * ses options le demandent.
 */
export function runPackageScript(path: string, dir: string, name: string) {
  return runScript(path, packageScriptKey(dir, name), name, (profile, admin) =>
    backend.runPackageScript(path, dir, name, profile, admin),
  );
}

/** Exécute le fichier de script `file` dans un terminal ouvert dans son dossier. */
export function runScriptFile(path: string, file: string) {
  return runScript(path, scriptFileKey(file), fileName(file), (profile, admin) =>
    backend.runScriptFile(path, file, profile, admin),
  );
}

/** Nom d'un fichier (dernier élément de son chemin relatif). */
export const fileName = (file: string) => file.slice(file.lastIndexOf('/') + 1);

/** Dossier d'un fichier (vide : la racine du dépôt). */
export const fileDir = (file: string) => file.slice(0, Math.max(0, file.lastIndexOf('/')));

/** Interpréteur affiché en face d'un fichier de script. */
export const SCRIPT_RUNNERS: Record<ScriptKind, string> = {
  powershell: 'PowerShell',
  batch: 'cmd',
  shell: 'bash',
  node: 'node',
  python: 'python',
};

/** Exécute une commande personnalisée dans un terminal, dans le dépôt `path`. */
export async function runCustomCommand(path: string, command: CustomCommand) {
  await attempt(t('run.failed', { name: command.name }), () =>
    backend.runCustomCommand(path, command.id),
  );
}

/** Identifiant d'une nouvelle commande. */
export const newCommandId = () =>
  globalThis.crypto?.randomUUID?.() ??
  `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;

/** Commande d'un script, abrégée pour un menu. */
export const shortCommand = (command: string, max = 34) => {
  const line = command.replace(/\s+/g, ' ').trim();
  return line.length > max ? `${line.slice(0, max - 1)}…` : line;
};
