/**
 * Sources partagées du mode démo : une source Git « equipe-skills » (3 skills, 2 hooks),
 * une mise à jour disponible avec son journal, et une copie modifiée sur place (conflit).
 * Tout est simulé en mémoire, comme le reste du moteur de démo.
 */
import type {
  AutoAccept,
  AppError,
  DeploymentStatus,
  DeploymentView,
  GlobalSkill,
  NewSource,
  SkillTarget,
  Source,
  SourceCheck,
  SourceContent,
  SourceOptions,
  SourcesCheck,
  SourcesInfo,
  SourceStatus,
  SourceView,
} from '../types';

const CLAUDE_DIR = '/home/demo/.claude/skills';
const COPILOT_DIR = '/home/demo/.copilot/skills';
const AGENTS_DIR = '/home/demo/.agents/skills';
const CACHE = '/home/demo/.local/share/gitsune/sources';
const TARGETS: SkillTarget[] = ['claude', 'copilot', 'agents'];
const DIRS: Record<SkillTarget, string> = {
  claude: CLAUDE_DIR,
  copilot: COPILOT_DIR,
  agents: AGENTS_DIR,
};

interface DemoSource {
  source: Source;
  content: SourceContent;
  /** Contenu de la version disponible (appliqué par « Mettre à jour »). */
  next: SourceContent | null;
  /** États particuliers des déploiements (`skill|cible`). */
  states: Map<string, DeploymentStatus>;
}

const now = () => Math.floor(Date.now() / 1000);
const fail = (code: string, subject?: string): never => {
  throw { code, subject } satisfies AppError;
};

const skill = (dir: string, description: string, files = 1, path = `skills/${dir}`) => ({
  dir,
  path,
  name: dir,
  description,
  files,
});

/** Contenu utilisé d'une source, selon les ressources qu'elle fournit (comme le moteur). */
function scoped(s: DemoSource): SourceContent {
  const { scope } = s.source;
  return {
    ...s.content,
    hooks: scope === 'skills' ? [] : s.content.hooks,
    skills: scope === 'hooks' ? [] : s.content.skills,
    instructions: scope === 'hooks' ? 0 : s.content.instructions,
    instructionItems: scope === 'hooks' ? [] : s.content.instructionItems,
  };
}

/** Ajouts acceptés d'office par défaut (comme `AutoAccept::default` du moteur). */
const AUTO_ACCEPT: AutoAccept = { skills: true, tools: false, executables: false };

function initial(): DemoSource[] {
  const team: Source = {
    id: 'equipe-skills-1a2b3c',
    name: 'equipe-skills',
    kind: 'git',
    location: 'https://github.com/contoso/equipe-skills.git',
    channel: 'stable',
    branch: null,
    policy: 'prompt',
    autoAccept: { ...AUTO_ACCEPT },
    accountId: null,
    current: '7d1e2f0a9b8c',
    currentLabel: 'v1.3.0',
    previous: '5a4b3c2d1e0f',
    previousLabel: 'v1.2.1',
    available: '9f8e7d6c5b4a',
    availableLabel: 'v1.4.0',
    changelog: [
      {
        id: '9f8e7d6c5b4a3210',
        summary: 'revue-de-code : vérifier les textes traduits',
        author: 'Léa Martin',
        time: now() - 3600 * 5,
      },
      {
        id: '8e7d6c5b4a392817',
        summary: 'pre-push : ignorer les branches de brouillon',
        author: 'MrBiggleux',
        time: now() - 3600 * 26,
      },
      {
        id: '7d6c5b4a39281706',
        summary: 'release : étape de notes de version',
        author: 'Camille Rousseau',
        time: now() - 3600 * 50,
      },
    ],
    lastCheck: now() - 2 * 3600,
    lastError: null,
    targets: ['claude', 'copilot'],
    excluded: [],
    scope: 'all',
    recursive: false,
  };
  const content: SourceContent = {
    pack: { name: 'Skills de l’équipe', description: 'Hooks et skills partagés', version: '1.3.0' },
    hooks: ['commit-msg', 'pre-push'],
    skills: [
      skill('conventions-dotnet', 'Conventions C# et .NET de l’équipe', 2),
      skill('release', 'Prépare une version : journal, tag, notes', 3),
      skill('revue-de-code', 'Relit un diff avant la pull request'),
    ],
    instructions: 2,
    instructionItems: [
      {
        name: 'conventions',
        path: 'instructions/conventions.md',
        title: 'Conventions de l’équipe',
        description: 'Nommage, commits, revue',
        applyTo: null,
      },
      {
        name: 'securite',
        path: 'instructions/securite.md',
        title: 'Sécurité',
        description: 'Secrets, dépendances, données personnelles',
        applyTo: 'src/**',
      },
    ],
  };
  return [
    {
      source: team,
      content,
      next: {
        ...content,
        pack: { ...content.pack!, version: '1.4.0' },
        skills: content.skills.map((s) => (s.dir === 'revue-de-code' ? { ...s, files: 2 } : s)),
      },
      // Une copie modifiée sur place (Copilot), une skill déjà présente chez Claude.
      states: new Map<string, DeploymentStatus>([['release|copilot', 'modified']]),
    },
  ];
}

let sources = initial();
let checkHours = 6;

const find = (id: string) => sources.find((s) => s.source.id === id) ?? fail('notFound', id);

function deployments(s: DemoSource): DeploymentView[] {
  const out: DeploymentView[] = [];
  for (const target of s.source.targets) {
    for (const k of scoped(s).skills) {
      if (s.source.excluded.includes(k.dir)) continue;
      const status = s.states.get(`${k.dir}|${target}`) ?? 'ok';
      out.push({
        skill: k.dir,
        target,
        path: `${DIRS[target]}/${k.dir}`,
        mode: status === 'foreign' ? null : status === 'ok' ? 'link' : 'copy',
        status,
        detail: null,
      });
    }
  }
  return out;
}

function view(s: DemoSource): SourceView {
  const deployed = deployments(s);
  const conflict = deployed.some((d) => d.status === 'modified' || d.status === 'foreign');
  const status: SourceStatus = s.source.lastError
    ? 'error'
    : conflict
      ? 'conflict'
      : s.source.available
        ? 'update-available'
        : 'up-to-date';
  return {
    ...structuredClone(s.source),
    status,
    content: structuredClone(scoped(s)),
    deployments: deployed,
    hooksDir: scoped(s).hooks.length ? `${CACHE}/${s.source.id}/hooks` : null,
    canRollback: !!s.source.previous,
  };
}

export function demoSourcesInfo(): SourcesInfo {
  return {
    sources: sources.map(view),
    checkHours,
    claudeDir: CLAUDE_DIR,
    copilotDir: COPILOT_DIR,
    agentsDir: AGENTS_DIR,
  };
}

export function demoAddSource(input: NewSource): SourcesInfo {
  const location = input.location.trim();
  if (!location) fail('notFound', '');
  const norm = (l: string) =>
    l
      .toLowerCase()
      .replace(/\.git$/, '')
      .replace(/[/\\]+$/, '');
  if (sources.some((s) => norm(s.source.location) === norm(location)))
    fail('alreadyExists', location);
  const git = /:\/\/|^[\w.-]+@[\w.-]+:/.test(location);
  const name =
    input.name?.trim() ||
    location
      .replace(/[/\\]+$/, '')
      .split(/[/\\:]/)
      .pop()!
      .replace(/\.git$/, '');
  const id = `${name.toLowerCase().replace(/[^a-z0-9-]/g, '-')}-${Math.random().toString(16).slice(2, 8)}`;
  sources.push({
    source: {
      id,
      name,
      kind: input.kind ?? (git ? 'git' : 'folder'),
      location,
      channel: input.channel,
      branch: input.branch ?? null,
      // Comme le moteur : « proposer » sauf choix explicite.
      policy: input.policy ?? 'prompt',
      autoAccept: { ...AUTO_ACCEPT },
      accountId: input.accountId ?? null,
      current: 'a1b2c3d4e5f6',
      currentLabel: git
        ? input.channel === 'stable'
          ? 'v1.0.0'
          : `${input.branch || 'main'}@a1b2c3d`
        : new Date().toISOString().slice(0, 16).replace('T', ' '),
      previous: null,
      previousLabel: null,
      available: null,
      availableLabel: null,
      changelog: [],
      lastCheck: now(),
      lastError: null,
      targets: [],
      excluded: [],
      scope: input.scope ?? 'all',
      recursive: input.recursive ?? false,
    },
    content: {
      pack: null,
      hooks: input.scope === 'hooks' ? ['pre-commit', 'commit-msg'] : [],
      skills:
        input.scope === 'hooks'
          ? []
          : [skill('documentation', 'Rédige la documentation d’une fonctionnalité')],
      instructions: 0,
      instructionItems: [],
    },
    next: null,
    states: new Map(),
  });
  return demoSourcesInfo();
}

export function demoSetSourceOptions(id: string, options: SourceOptions): SourcesInfo {
  const s = find(id);
  const src = s.source;
  if (options.name?.trim()) src.name = options.name.trim();
  if (options.channel && options.channel !== src.channel) {
    src.channel = options.channel;
    src.available = null;
    src.availableLabel = null;
    src.changelog = [];
  }
  if (options.branch !== undefined) src.branch = options.branch.trim() || null;
  if (options.policy) src.policy = options.policy;
  if (options.autoAccept) src.autoAccept = { ...options.autoAccept };
  if (options.accountId !== undefined) src.accountId = options.accountId || null;
  if (options.targets) src.targets = TARGETS.filter((t) => options.targets!.includes(t));
  if (options.excluded) src.excluded = [...options.excluded];
  if (options.scope) src.scope = options.scope;
  if (options.recursive !== undefined) src.recursive = options.recursive;
  return demoSourcesInfo();
}

export function demoRemoveSource(id: string): SourcesInfo {
  find(id);
  sources = sources.filter((s) => s.source.id !== id);
  return demoSourcesInfo();
}

function apply(s: DemoSource) {
  const src = s.source;
  if (!src.available) return;
  src.previous = src.current;
  src.previousLabel = src.currentLabel;
  src.current = src.available;
  src.currentLabel = src.availableLabel;
  src.available = null;
  src.availableLabel = null;
  src.changelog = [];
  src.review = [];
  if (s.next) {
    const before = s.content;
    s.content = s.next;
    s.next = before;
  }
}

export function demoCheckSources(id: string | null): SourcesCheck {
  const targets = id ? [find(id)] : sources;
  const results: SourceCheck[] = targets.map((s) => {
    const src = s.source;
    src.lastCheck = now();
    const result: SourceCheck = {
      id: src.id,
      name: src.name,
      available: null,
      applied: null,
      changes: src.changelog.length,
      error: null,
    };
    if (src.available) {
      if (src.policy === 'auto') {
        result.applied = src.availableLabel;
        apply(s);
      } else result.available = src.availableLabel;
    }
    return result;
  });
  return { info: demoSourcesInfo(), results };
}

export function demoUpdateSource(id: string): SourcesInfo {
  apply(find(id));
  return demoSourcesInfo();
}

/** Branches d'une source Git de démonstration (la branche par défaut d'abord). */
export function demoSourceBranches(id: string): string[] {
  const s = find(id);
  if (s.source.kind !== 'git') return [];
  const main = s.source.branch && s.source.branch !== 'main' ? [s.source.branch] : [];
  return ['main', 'develop', ...main, 'release/2026.11'].filter(
    (b, i, all) => all.indexOf(b) === i,
  );
}

export function demoRollbackSource(id: string): SourcesInfo {
  const s = find(id);
  const src = s.source;
  if (!src.previous) return demoSourcesInfo();
  [src.current, src.previous] = [src.previous, src.current];
  [src.currentLabel, src.previousLabel] = [src.previousLabel, src.currentLabel];
  if (s.next) [s.content, s.next] = [s.next, s.content];
  return demoSourcesInfo();
}

export function demoResolveSourceSkill(
  id: string,
  skillDir: string,
  target: SkillTarget,
  keep: boolean,
): SourcesInfo {
  const s = find(id);
  const key = `${skillDir}|${target}`;
  if (!s.states.has(key)) fail('notFound', skillDir);
  if (keep) s.states.set(key, 'kept');
  else s.states.delete(key);
  return demoSourcesInfo();
}

export function demoSetSourcesCheckHours(hours: number): SourcesInfo {
  checkHours = Math.max(0, Math.min(168, Math.round(hours)));
  return demoSourcesInfo();
}

/** Hooks d'une source (pour les hooks globaux de la démo). */
export function demoSourceHooks(id: string): { dir: string; hooks: string[] } {
  const s = find(id);
  const { hooks } = scoped(s);
  if (!hooks.length) fail('noHooks', s.source.name);
  return { dir: `${CACHE}/${id}/hooks`, hooks: [...hooks] };
}

export function demoGlobalSkills(): GlobalSkill[] {
  const out: GlobalSkill[] = [];
  for (const s of sources) {
    const byName = new Map<string, SkillTarget[]>();
    for (const d of deployments(s)) {
      if (d.status === 'foreign' || d.status === 'failed') continue;
      byName.set(d.skill, [...(byName.get(d.skill) ?? []), d.target]);
    }
    for (const [name, targets] of byName) out.push({ name, source: s.source.name, targets });
  }
  return out.sort((a, b) => a.name.localeCompare(b.name));
}

/** Source et contenu de sa version installée (déploiements dans les dépôts de la démo). */
export function demoSourceSnapshot(id: string): { source: Source; content: SourceContent } | null {
  const s = sources.find((x) => x.source.id === id);
  return s ? { source: structuredClone(s.source), content: structuredClone(scoped(s)) } : null;
}

/** Sources installées (pour proposer leurs éléments dans un dépôt). */
export function demoSourceSnapshots(): { source: Source; content: SourceContent }[] {
  return sources.map((s) => ({
    source: structuredClone(s.source),
    content: structuredClone(scoped(s)),
  }));
}
