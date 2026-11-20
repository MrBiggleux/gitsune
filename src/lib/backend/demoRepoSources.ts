/**
 * Moteur de démo : éléments de sources partagées déployés dans un dépôt (skills, hooks,
 * blocs d'instructions), comme crates/gitsune-core/src/repo_sources.rs. Le dépôt `gitsune`
 * de la démo a une skill partagée avec une mise à jour (bandeau), une copie locale à jour
 * et un bloc géré dans AGENTS.md, modifié localement (conflit).
 *
 * Une règle de déploiement couvre l'espace de démonstration (`DEMO_ROOT`, une fois ajouté à
 * l'accueil) : la skill `revue-de-code` pour Claude, posée par la règle dans chaque dépôt,
 * sauf `experiences/rust-playground`, « ajouté plus tard » (pastille des déploiements en
 * attente), et ceux qu'on y clone.
 *
 * Les fichiers sont ceux de la page « Assistants IA » (demoAi.ts) ; les écritures passent
 * par `effects` pour apparaître dans les modifications du dépôt simulé.
 */
import { blockContent, findBlocks, hashText, removeBlock, upsertBlock } from '../managedBlocks';
import type {
  AppError,
  DeployRule,
  PlanRequest,
  RepoApplyResult,
  RepoDeployInput,
  RepoDeployment,
  RepoPlan,
  RepoDeploymentKey,
  RepoDeploymentView,
  RepoSourceOffer,
  RepoSourcesInfo,
  RepoSourcesSummary,
  RepoTarget,
  RepoUpdateReport,
  SourceConflictFile,
  Source,
  SourceContent,
} from '../types';
import { demoReadRepoFile, demoRepoFileExists, demoSeedRepoFile } from './demoAi';
import { DEMO_ROOT } from './demoData';
import { demoSourceSnapshot, demoSourceSnapshots } from './demoSources';

/** Effets sur le dépôt simulé : écrire (et lister dans les modifications), supprimer. */
export interface RepoEffects {
  write(rel: string, content: string): void;
  /** Fichier non commité (mode local : exclu de Git). */
  writeLocal(rel: string, content: string): void;
  remove(rel: string): void;
}

const manifests = new Map<string, RepoDeployment[]>();

const fail = (code: string, subject?: string): never => {
  throw { code, subject } satisfies AppError;
};

const sameKey = (a: RepoDeploymentKey, b: RepoDeploymentKey) =>
  a.sourceId === b.sourceId && a.kind === b.kind && a.item === b.item && a.target === b.target;

const slug = (name: string) =>
  name
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '') || 'source';

const BLOCK_TARGETS: RepoTarget[] = [
  'agents-md',
  'claude-md',
  'claude-local-md',
  'copilot-instructions',
];
const isBlock = (t: RepoTarget) => BLOCK_TARGETS.includes(t);

function targetPath(source: Source, key: RepoDeploymentKey): string {
  switch (key.target) {
    case 'claude':
      return `.claude/skills/${key.item}`;
    case 'copilot':
      return `.github/skills/${key.item}`;
    case 'hooks':
      return '.githooks';
    case 'agents-md':
      return 'AGENTS.md';
    case 'claude-md':
      return 'CLAUDE.md';
    case 'claude-local-md':
      return 'CLAUDE.local.md';
    case 'copilot-instructions':
      return '.github/copilot-instructions.md';
    case 'copilot-file':
      return `.github/instructions/${slug(source.name)}-${key.item}.instructions.md`;
  }
}

const HEADERS: Partial<Record<RepoTarget, string>> = {
  'agents-md': '# Consignes pour les agents\n\n',
  'claude-md': '# Notes pour Claude\n\n',
  'claude-local-md': '# Notes personnelles pour Claude (non commitées)\n\n',
  'copilot-instructions': '# Instructions pour GitHub Copilot\n\n',
};

/** Textes simulés d'une source, qui changent avec sa version. */
function incoming(
  source: Source,
  content: SourceContent,
  d: Pick<RepoDeployment, 'kind' | 'item' | 'target' | 'path'>,
  label: string,
): Record<string, string> | string | null {
  if (d.kind === 'skill') {
    const skill = content.skills.find((s) => s.dir === d.item);
    if (!skill) return null;
    return {
      [`${d.path}/SKILL.md`]: `---\nname: ${skill.name}\ndescription: ${skill.description ?? ''}\n---\n# ${skill.name}\n\n${skill.description ?? ''}.\n\n## Étapes\n\n1. Lire le diff complet.\n2. Vérifier les textes traduits (fr, en, sr).\n3. Proposer des correctifs.\n\n_Version ${label} de « ${source.name} »._\n`,
    };
  }
  if (d.kind === 'hooks') {
    if (!content.hooks.length) return null;
    return Object.fromEntries(
      content.hooks.map((h) => [
        `${d.path}/${h}`,
        `#!/bin/sh\n# ${h} — « ${source.name} » ${label}\nexit 0\n`,
      ]),
    );
  }
  const item = content.instructionItems.find((i) => i.name === d.item);
  if (!item) return null;
  const body = `## ${item.title}\n\n- ${item.description ?? ''}.\n- Titres de commits en Conventional Commits.\n- Version ${label} de « ${source.name} ».`;
  if (d.target === 'copilot-file')
    return {
      [d.path]: `---\napplyTo: "${item.applyTo ?? '**'}"\n---\n\n<!-- Fichier géré par Gitsune (source « ${source.name} ») : il est remplacé à chaque mise à jour. -->\n\n${body}\n`,
    };
  return body;
}

function manifestOf(path: string): RepoDeployment[] {
  let list = manifests.get(path);
  if (!list) {
    list = path.endsWith('/gitsune') ? seed(path) : seedByRule(path);
    manifests.set(path, list);
  }
  return list;
}

/** Source et skill de la règle de démonstration (espace `DEMO_ROOT`). */
const RULE_SOURCE = 'equipe-skills-1a2b3c';
const RULE_SKILL = 'revue-de-code';
/** Dépôts de l'espace de démonstration déjà présents quand la règle a été appliquée. */
const ADDED_LATER = [`${DEMO_ROOT}/experiences/rust-playground`];
/** Dépôts de départ de l'espace (un clone ou un dépôt créé ensuite n'a pas la règle). */
const seededAtStart = (path: string) =>
  path.startsWith(`${DEMO_ROOT}/`) && !ADDED_LATER.includes(path);

/**
 * Skill posée par la règle de démonstration dans un dépôt de l'espace, à la version
 * courante. Un dépôt cloné pendant la démo n'en a pas : il apparaît dans le plan.
 */
function seedByRule(path: string): RepoDeployment[] {
  if (!seededAtStart(path) || clonedDuringDemo.has(path)) return [];
  const snap = demoSourceSnapshot(RULE_SOURCE);
  if (!snap) return [];
  const { source, content } = snap;
  const key: RepoDeploymentKey = {
    sourceId: source.id,
    kind: 'skill',
    item: RULE_SKILL,
    target: 'claude',
  };
  const d: RepoDeployment = {
    ...key,
    sourceName: source.name,
    mode: 'shared',
    path: targetPath(source, key),
    link: null,
    version: source.current,
    versionLabel: source.currentLabel,
    files: {},
    ignored: null,
    byRule: true,
  };
  const files = incoming(source, content, d, source.currentLabel ?? '') as Record<string, string>;
  for (const [rel, text] of Object.entries(files)) {
    demoSeedRepoFile(path, rel, text, 'tracked');
    d.files[rel] = hashText(text);
  }
  return [d];
}

/** Dépôts clonés pendant la démo : aucun déploiement de départ. */
const clonedDuringDemo = new Set<string>();
export const demoMarkCloned = (path: string) => clonedDuringDemo.add(path);

/** Déploiements de départ du dépôt `gitsune` (fichiers posés à l'ancienne version). */
function seed(path: string): RepoDeployment[] {
  const snap = demoSourceSnapshot('equipe-skills-1a2b3c');
  if (!snap) return [];
  const { source, content } = snap;
  const old = { version: source.previous, versionLabel: source.previousLabel ?? 'v1.2.1' };
  const make = (
    key: Omit<RepoDeploymentKey, 'sourceId'>,
    mode: RepoDeployment['mode'],
    version: { version: string | null; versionLabel: string | null },
  ): RepoDeployment => {
    const full = { sourceId: source.id, ...key };
    return {
      ...full,
      sourceName: source.name,
      mode,
      path: targetPath(source, full),
      link: mode === 'local' ? 'copy' : null,
      ...version,
      files: {},
      ignored: null,
    };
  };
  const out: RepoDeployment[] = [];
  // Skill partagée, déployée à l'ancienne version : mise à jour proposée.
  // Posée par la règle de l'espace de démonstration (page « Assistants IA » : son origine).
  const shared = {
    ...make({ kind: 'skill', item: RULE_SKILL, target: 'claude' }, 'shared', old),
    byRule: path.startsWith(`${DEMO_ROOT}/`),
  };
  const sharedFiles = incoming(source, content, shared, old.versionLabel) as Record<string, string>;
  for (const [rel, text] of Object.entries(sharedFiles)) {
    demoSeedRepoFile(path, rel, text, 'tracked');
    shared.files[rel] = hashText(text);
  }
  out.push(shared);
  // Copie locale (Copilot), à jour.
  const current = { version: source.current, versionLabel: source.currentLabel };
  const local = make({ kind: 'skill', item: 'release', target: 'copilot' }, 'local', current);
  const localFiles = incoming(source, content, local, current.versionLabel ?? '') as Record<
    string,
    string
  >;
  for (const [rel, text] of Object.entries(localFiles)) {
    demoSeedRepoFile(path, rel, text, 'ignored');
    local.files[rel] = hashText(text);
  }
  out.push(local);
  // Bloc géré dans AGENTS.md, ancienne version, puis modifié dans le dépôt (conflit).
  const block = make(
    { kind: 'instruction', item: 'conventions', target: 'agents-md' },
    'shared',
    old,
  );
  const key = `${slug(source.name)}/conventions`;
  const body = incoming(source, content, block, old.versionLabel) as string;
  const agents = upsertBlock(demoReadRepoFile(path, 'AGENTS.md'), key, old.versionLabel, body)!;
  block.files[key] = hashText(body);
  demoSeedRepoFile(
    path,
    'AGENTS.md',
    // Modification à l'intérieur du bloc (le texte du dépôt, au-dessus, reste tel quel).
    agents.replace(
      '- Nommage, commits, revue.',
      '- Nommage, commits, revue.\n- Relire aussi les traductions serbes.',
    ),
    'tracked',
  );
  out.push(block);
  return out;
}

/** Fichiers modifiés depuis le déploiement. */
function modified(path: string, d: RepoDeployment): string[] {
  if (isBlock(d.target)) {
    const text = demoReadRepoFile(path, d.path);
    const [key, hash] = Object.entries(d.files)[0] ?? [];
    const block = findBlocks(text)?.find((b) => b.key === key);
    return block && hashText(blockContent(text, block)) === hash ? [] : [d.path];
  }
  if (d.link && d.link !== 'copy') return [];
  return Object.entries(d.files)
    .filter(
      ([rel, hash]) =>
        !demoRepoFileExists(path, rel) || hashText(demoReadRepoFile(path, rel)) !== hash,
    )
    .map(([rel]) => rel);
}

function view(path: string, d: RepoDeployment): RepoDeploymentView {
  const out: RepoDeploymentView = {
    ...structuredClone(d),
    status: 'up-to-date',
    update: false,
    availableLabel: null,
    versionIgnored: false,
    modified: [],
    detail: null,
  };
  const snap = demoSourceSnapshot(d.sourceId);
  if (!snap) return { ...out, status: 'source-missing' };
  if (!incoming(snap.source, snap.content, d, '')) return { ...out, status: 'orphan' };
  const follows = (d.link && d.link !== 'copy') || (d.kind === 'hooks' && d.mode === 'local');
  out.update = !follows && d.version !== snap.source.current;
  if (out.update) {
    out.availableLabel = snap.source.currentLabel;
    out.versionIgnored = !!d.ignored && d.ignored === snap.source.current;
  }
  out.modified = modified(path, d);
  if (out.modified.length) out.status = 'modified';
  else if (out.update) out.status = 'update-available';
  return out;
}

function offers(): RepoSourceOffer[] {
  return demoSourceSnapshots().map(({ source, content }) => ({
    sourceId: source.id,
    sourceName: source.name,
    versionLabel: source.currentLabel,
    items: [
      ...content.skills.map((s) => ({
        kind: 'skill' as const,
        item: s.dir,
        title: s.name,
        description: s.description,
      })),
      ...(content.hooks.length
        ? [
            {
              kind: 'hooks' as const,
              item: 'hooks',
              title: content.hooks.join(', '),
              description: null,
            },
          ]
        : []),
      ...content.instructionItems.map((i) => ({
        kind: 'instruction' as const,
        item: i.name,
        title: i.title,
        description: i.description,
      })),
    ],
  }));
}

export function demoRepoSources(path: string): RepoSourcesInfo {
  return { deployments: manifestOf(path).map((d) => view(path, d)), offers: offers() };
}

/** Écrit le contenu voulu ; renvoie les empreintes à noter. */
function write(
  path: string,
  d: RepoDeployment,
  want: Record<string, string> | string,
  label: string,
  effects: RepoEffects,
  source: Source,
): Record<string, string> {
  if (typeof want === 'string') {
    const key = `${slug(source.name)}/${d.item}`;
    const current = demoRepoFileExists(path, d.path)
      ? demoReadRepoFile(path, d.path)
      : (HEADERS[d.target] ?? '');
    const text = upsertBlock(current, key, label, want) ?? fail('managedBlock', d.path);
    (d.mode === 'local' ? effects.writeLocal : effects.write)(d.path, text);
    return { [key]: hashText(want.trimEnd()) };
  }
  for (const [rel, hash] of Object.entries(d.files))
    if (!(rel in want) && hashText(demoReadRepoFile(path, rel)) === hash) effects.remove(rel);
  const hashes: Record<string, string> = {};
  for (const [rel, text] of Object.entries(want)) {
    (d.mode === 'local' ? effects.writeLocal : effects.write)(rel, text);
    hashes[rel] = hashText(text);
  }
  return hashes;
}

export function demoDeployToRepo(
  path: string,
  input: RepoDeployInput,
  effects: RepoEffects,
  byRule = false,
): RepoSourcesInfo {
  const list = manifestOf(path);
  if (list.some((d) => sameKey(d, input))) fail('alreadyExists', input.item);
  const snap = demoSourceSnapshot(input.sourceId) ?? fail('notFound', input.sourceId);
  const { source, content } = snap;
  const { mode, ...key } = input;
  const d: RepoDeployment = {
    ...key,
    sourceName: source.name,
    mode,
    path: targetPath(source, key),
    link: mode === 'local' && input.kind === 'skill' ? 'copy' : null,
    version: source.current,
    versionLabel: source.currentLabel,
    files: {},
    ignored: null,
    byRule,
  };
  const want =
    incoming(source, content, d, source.currentLabel ?? '') ?? fail('notFound', key.item);
  if (typeof want !== 'string') {
    const taken = Object.keys(want).find((rel) => demoRepoFileExists(path, rel));
    if (taken) fail('foreignPath', taken);
  } else if (findBlocks(demoReadRepoFile(path, d.path))?.some((b) => b.key.endsWith(`/${d.item}`)))
    fail('alreadyExists', d.item);
  if (input.kind === 'hooks' && mode === 'local') {
    d.path = `/home/demo/.local/share/gitsune/sources/${source.id}/hooks`;
  } else d.files = write(path, d, want, source.currentLabel ?? '', effects, source);
  list.push(d);
  return demoRepoSources(path);
}

export function demoUpdateRepo(
  path: string,
  keys: RepoDeploymentKey[] | null,
  force: boolean,
  effects: RepoEffects,
  localOnly = false,
): RepoUpdateReport {
  const report: RepoUpdateReport = { applied: [], conflicts: [] };
  for (const d of manifestOf(path)) {
    if (keys && !keys.some((k) => sameKey(k, d))) continue;
    if (localOnly && d.mode !== 'local') continue;
    if ((d.link && d.link !== 'copy') || (d.kind === 'hooks' && d.mode === 'local')) continue;
    const snap = demoSourceSnapshot(d.sourceId);
    if (!snap || (d.version === snap.source.current && !force)) continue;
    const label = snap.source.currentLabel ?? '';
    const want = incoming(snap.source, snap.content, d, label);
    if (!want) continue;
    if (modified(path, d).length && !force) {
      report.conflicts.push(pick(d));
      continue;
    }
    if (force && isBlock(d.target)) {
      // Bloc réécrit tel quel (« Prendre la nouvelle version »).
      d.files = {};
    }
    d.files = write(path, { ...d, files: force ? {} : d.files }, want, label, effects, snap.source);
    d.version = snap.source.current;
    d.versionLabel = snap.source.currentLabel;
    d.ignored = null;
    report.applied.push(pick(d));
  }
  return report;
}

const pick = (d: RepoDeploymentKey): RepoDeploymentKey => ({
  sourceId: d.sourceId,
  kind: d.kind,
  item: d.item,
  target: d.target,
});

export function demoResolveRepo(
  path: string,
  key: RepoDeploymentKey,
  keep: boolean,
  effects: RepoEffects,
): RepoSourcesInfo {
  const d = manifestOf(path).find((x) => sameKey(x, key)) ?? fail('notFound', key.item);
  if (!keep) {
    demoUpdateRepo(path, [key], true, effects);
    return demoRepoSources(path);
  }
  if (isBlock(d.target)) {
    const text = demoReadRepoFile(path, d.path);
    const [k] = Object.keys(d.files);
    const block = findBlocks(text)?.find((b) => b.key === k) ?? fail('notFound', d.path);
    d.files = { [k]: hashText(blockContent(text, block)) };
  } else {
    for (const rel of Object.keys(d.files))
      if (demoRepoFileExists(path, rel)) d.files[rel] = hashText(demoReadRepoFile(path, rel));
  }
  const snap = demoSourceSnapshot(d.sourceId);
  if (snap) {
    d.version = snap.source.current;
    d.versionLabel = snap.source.currentLabel;
  }
  return demoRepoSources(path);
}

export function demoIgnoreRepoVersion(path: string, sourceId: string): RepoSourcesInfo {
  const current = demoSourceSnapshot(sourceId)?.source.current ?? null;
  for (const d of manifestOf(path)) if (d.sourceId === sourceId) d.ignored = current;
  return demoRepoSources(path);
}

export function demoRemoveFromRepo(
  path: string,
  key: RepoDeploymentKey,
  effects: RepoEffects,
): RepoSourcesInfo {
  const list = manifestOf(path);
  const index = list.findIndex((x) => sameKey(x, key));
  if (index < 0) fail('notFound', key.item);
  const d = list[index];
  if (isBlock(d.target)) {
    if (modified(path, d).length) fail('locallyModified', d.path);
    const [k] = Object.keys(d.files);
    const text = removeBlock(demoReadRepoFile(path, d.path), k) ?? fail('managedBlock', d.path);
    effects.write(d.path, text);
  } else {
    for (const [rel, hash] of Object.entries(d.files))
      if (hashText(demoReadRepoFile(path, rel)) === hash) effects.remove(rel);
  }
  list.splice(index, 1);
  return demoRepoSources(path);
}

export function demoRepoConflict(path: string, key: RepoDeploymentKey): SourceConflictFile[] {
  const d = manifestOf(path).find((x) => sameKey(x, key)) ?? fail('notFound', key.item);
  const snap = demoSourceSnapshot(d.sourceId) ?? fail('notFound', d.sourceId);
  const want = incoming(snap.source, snap.content, d, snap.source.currentLabel ?? '');
  if (!want) return [];
  if (typeof want === 'string') {
    const text = demoReadRepoFile(path, d.path);
    const [k] = Object.keys(d.files);
    const block = findBlocks(text)?.find((b) => b.key === k);
    return [{ path: d.path, local: block ? blockContent(text, block) : '', incoming: want }];
  }
  // Fichiers déployés et nouvelle version : ceux qui diffèrent du dépôt.
  const rels = [...new Set([...Object.keys(d.files), ...Object.keys(want)])].sort();
  return rels
    .map((rel) => ({
      path: rel,
      local: demoRepoFileExists(path, rel) ? demoReadRepoFile(path, rel) : '',
      incoming: want[rel] ?? '',
    }))
    .filter((f) => f.local !== f.incoming);
}

export function demoRefreshRepos(
  paths: string[],
  effectsOf: (path: string) => RepoEffects | null,
): RepoSourcesSummary[] {
  const out: RepoSourcesSummary[] = [];
  for (const path of paths.slice(0, 50)) {
    const effects = effectsOf(path);
    if (!effects) continue;
    const list = manifestOf(path);
    if (!list.length) continue;
    const refreshed = demoUpdateRepo(path, null, false, effects, true).applied.length;
    const views = list.map((d) => view(path, d));
    out.push({
      path,
      sources: [...new Set(list.map((d) => d.sourceId))],
      pending: views.filter((v) => v.status === 'update-available' && !v.versionIgnored).length,
      conflicts: views.filter((v) => v.status === 'modified' && v.update && !v.versionIgnored)
        .length,
      refreshed,
    });
  }
  return out;
}

/* Règles de déploiement par espace de travail (comme crates/gitsune-core/src/deploy_rules.rs) */

let rules: DeployRule[] = [
  {
    sourceId: RULE_SOURCE,
    root: DEMO_ROOT,
    items: [{ kind: 'skill', item: RULE_SKILL }],
    skillTargets: ['claude'],
    instructionTarget: 'agents-md',
    mode: 'shared',
    repos: {},
  },
];

export function demoDeployRules(): DeployRule[] {
  return rules;
}

export function demoSetDeployRule(rule: DeployRule): DeployRule[] {
  const repos = Object.fromEntries(
    Object.entries(rule.repos).filter(
      ([, e]) => e.excluded || e.add.length > 0 || e.remove.length > 0,
    ),
  );
  const clean = { ...rule, repos };
  // Règle sans élément gardée (comme le moteur) : le plan retire ce qu'elle avait posé.
  rules = rules.filter((r) => !(r.sourceId === rule.sourceId && r.root === rule.root));
  rules.push(clean);
  return rules;
}

export function demoDeployPlan(
  sourceId: string,
  requests: PlanRequest[],
  exists: (path: string) => boolean,
): RepoPlan[] {
  return requests.map((r): RepoPlan => {
    const plan: RepoPlan = {
      path: r.path,
      add: [],
      remove: [],
      kept: [],
      unchanged: 0,
      error: null,
    };
    if (!exists(r.path)) return { ...plan, error: { code: 'pathNotFound', subject: r.path } };
    const list = manifestOf(r.path);
    const wanted = r.wanted.filter((w) => w.sourceId === sourceId);
    for (const w of wanted) {
      if (list.some((d) => sameKey(d, w))) plan.unchanged += 1;
      else plan.add.push(w);
    }
    for (const d of list) {
      if (!d.byRule || d.sourceId !== sourceId || wanted.some((w) => sameKey(w, d))) continue;
      const files = d.link && d.link !== 'copy' ? [] : modified(r.path, d);
      if (files.length) plan.kept.push({ ...pick(d), files });
      else plan.remove.push(pick(d));
    }
    return plan;
  });
}

export function demoApplyDeployPlan(
  plans: RepoPlan[],
  effectsOf: (path: string) => RepoEffects,
): RepoApplyResult[] {
  return plans
    .filter((p) => !p.error)
    .map((p) => {
      const result: RepoApplyResult = { path: p.path, added: 0, removed: 0, failures: [] };
      const effects = effectsOf(p.path);
      const attempt = (item: string, run: () => void, done: () => void) => {
        try {
          run();
          done();
        } catch (error) {
          result.failures.push({ item, error: error as AppError });
        }
      };
      for (const key of p.remove)
        attempt(
          key.item,
          () => demoRemoveFromRepo(p.path, key, effects),
          () => (result.removed += 1),
        );
      for (const input of p.add)
        attempt(
          input.item,
          () => demoDeployToRepo(p.path, input, effects, true),
          () => (result.added += 1),
        );
      return result;
    });
}
