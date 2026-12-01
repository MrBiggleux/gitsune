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
import { isWindows } from './platform';
import type {
  CustomCommand,
  RepoScripts,
  ScriptKind,
  ScriptOptions,
  ShellKind,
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

/** Shell naturel d'un fichier de script (`null` : n'importe lequel, l'interpréteur suit). */
const NATURAL_SHELL: Partial<Record<ScriptKind, ShellKind>> = {
  powershell: 'powershell',
  batch: 'cmd',
};

/**
 * Profil choisi automatiquement pour un script (`kind` : type du fichier, `null` pour un
 * script de package.json) à partir du profil des scripts du dépôt (`base`, `null` : shell
 * par défaut). Le profil du dépôt est gardé s'il convient ; sinon un `.ps1` va dans
 * PowerShell (7 s'il est installé), un `.cmd` / `.bat` dans cmd. Visual Studio : un
 * `.cmd` lancé depuis le Developer PowerShell d'une installation passe dans son Developer
 * Command Prompt (et inversement), pour garder l'environnement de compilation.
 */
export function autoRunnerFor(
  kind: ScriptKind | null,
  base: string | null,
  profiles: TerminalProfile[],
): string | null {
  const want = kind ? NATURAL_SHELL[kind] : undefined;
  if (!want) return base;
  const has = (id: string) => profiles.some((p) => p.id === id && runsScripts(p));
  const current = base ? profiles.find((p) => p.id === base) : undefined;
  // Sans profil : le shell par défaut est PowerShell sous Windows.
  if (current ? current.shell === want : want === 'powershell' && isWindows) return base;
  const vs = /^vs-(?:powershell|cmd):(.+)$/.exec(base ?? '');
  if (vs) {
    const twin = `vs-${want === 'cmd' ? 'cmd' : 'powershell'}:${vs[1]}`;
    if (has(twin)) return twin;
  }
  const native = (want === 'cmd' ? ['cmd'] : ['pwsh', 'powershell']).find(has);
  return native ?? base;
}

/**
 * Profil où s'exécute le script `key` du dépôt `path` : celui choisi pour ce script s'il est
 * encore installé, sinon le choix automatique (`autoRunnerFor`).
 */
export function scriptRunnerFor(
  path: string,
  key: string,
  kind: ScriptKind | null,
  profiles: TerminalProfile[],
): string | null {
  const chosen = scriptOptionsFor(path, key).profile;
  const profile = chosen ? profiles.find((p) => p.id === chosen) : undefined;
  if (profile && runsScripts(profile)) return profile.id;
  return autoRunnerFor(kind, scriptProfileFor(path, profiles), profiles);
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
  if (merged.profile) options.profile = merged.profile;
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
  kind: ScriptKind | null,
  name: string,
  run: (profile: string | null, admin: boolean) => Promise<boolean>,
) {
  const profiles = await useRun
    .getState()
    .loadProfiles()
    .catch(() => []);
  const admin = scriptOptionsFor(path, key).admin ?? false;
  const ok = await attempt(t('run.failed', { name }), () =>
    run(scriptRunnerFor(path, key, kind, profiles), admin),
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
  return runScript(path, packageScriptKey(dir, name), null, name, (profile, admin) =>
    backend.runPackageScript(path, dir, name, profile, admin),
  );
}

/**
 * Exécute le fichier de script `file` (de type `kind`) dans un terminal ouvert dans son
 * dossier, avec le profil choisi pour lui ou celui qui convient à son type.
 */
export function runScriptFile(path: string, file: string, kind: ScriptKind) {
  return runScript(path, scriptFileKey(file), kind, fileName(file), (profile, admin) =>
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
