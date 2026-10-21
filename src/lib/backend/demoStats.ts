import type {
  AuthorStats,
  BranchStats,
  BranchStatsOptions,
  BranchStatsReport,
  RepoStats,
  RepoStatsOptions,
} from '../types';
import { hashString, makeRng, type DemoCommit, type DemoRepo } from './demoData';

const DAY = 86_400;

interface Entry {
  /** Commit réel, ou celui de l'auteur imité (historique généré). */
  id: string;
  name: string;
  email: string;
  time: number;
  /** Décalage horaire de l'auteur, en minutes. */
  offset: number;
  merge: boolean;
  files: { path: string; additions: number; deletions: number }[];
}

/** Commit d'une branche locale, sinon distante (nom court). */
const branchTip = (repo: DemoRepo, name: string) =>
  repo.branches.get(name) ?? repo.remoteBranches.get(name);

/** Commits atteignables depuis HEAD, une branche ou toutes les branches, hors remises. */
function reachable(repo: DemoRepo, all: boolean, branch?: string | null): DemoCommit[] {
  if (!all && branch && !branchTip(repo, branch)) {
    throw { code: 'refNotFound', subject: branch };
  }
  const starts = all
    ? [
        ...repo.branches.values(),
        ...repo.remoteBranches.values(),
        ...[...repo.tags.values()].map((t) => t.target),
      ]
    : [
        branch
          ? branchTip(repo, branch)
          : repo.head.branch
            ? repo.branches.get(repo.head.branch)
            : repo.head.commit,
      ].filter((c): c is string => !!c);
  return walk(repo, starts);
}

function walk(repo: DemoRepo, starts: string[]): DemoCommit[] {
  const seen = new Set<string>();
  const stack = [...starts];
  const out: DemoCommit[] = [];
  while (stack.length) {
    const id = stack.pop()!;
    if (seen.has(id)) continue;
    seen.add(id);
    const commit = repo.commits.get(id);
    if (!commit || commit.stash) continue;
    out.push(commit);
    stack.push(...commit.parents);
  }
  return out;
}

/**
 * Historique plus ancien que les commits de démonstration (qui ne couvrent que quelques
 * semaines), généré de façon déterministe pour que la carte annuelle ait de l'allure.
 */
function olderHistory(repo: DemoRepo, before: number, authors: Entry[]): Entry[] {
  const rng = makeRng(hashString(`stats:${repo.path}`));
  const people = authors.length
    ? [...new Map(authors.map((a) => [a.email.toLowerCase(), a])).values()]
    : [];
  if (!people.length) return [];
  const paths = [
    ...new Set(authors.flatMap((a) => a.files.map((f) => f.path))),
    'README.md',
    'package.json',
  ];
  const out: Entry[] = [];
  for (let day = 1; day <= 400; day++) {
    const date = before - day * DAY;
    const weekday = new Date(date * 1000).getDay();
    const weekend = weekday === 0 || weekday === 6;
    // Activité par vagues (versions), plus calme le week-end.
    const wave = 0.5 + 0.5 * Math.sin(day / 23);
    const chance = (weekend ? 0.18 : 0.62) * (0.35 + wave);
    if (rng() > chance) continue;
    const count = 1 + Math.floor(rng() * (weekend ? 2 : 5) * wave);
    for (let i = 0; i < count; i++) {
      // Le premier auteur fait la plus grosse part.
      const who = people[Math.min(people.length - 1, Math.floor(rng() ** 1.8 * people.length))];
      const hour = weekend ? 10 + Math.floor(rng() * 12) : 8 + Math.floor(rng() * 12);
      const files = Array.from({ length: 1 + Math.floor(rng() * 4) }, () => ({
        path: paths[Math.floor(rng() ** 1.4 * paths.length)],
        additions: Math.floor(rng() ** 2 * 120),
        deletions: Math.floor(rng() ** 2.4 * 60),
      }));
      out.push({
        id: who.id,
        name: who.name,
        email: who.email,
        time: date - (date % DAY) + hour * 3600 + Math.floor(rng() * 3600),
        offset: who.offset,
        merge: rng() < 0.08,
        files,
      });
    }
  }
  return out;
}

const pad = (n: number) => String(n).padStart(2, '0');

/** Statistiques simulées d'un dépôt de démonstration (même forme que le moteur Rust). */
export function demoStats(repo: DemoRepo, options: RepoStatsOptions): RepoStats {
  const started = performance.now();
  const recent: Entry[] = reachable(repo, options.allBranches, options.branch).map((c) => ({
    id: c.id,
    name: c.author.name,
    email: c.author.email,
    time: c.author.time,
    // La démo n'a pas de fuseau par commit : celui de la machine.
    offset: -new Date(c.author.time * 1000).getTimezoneOffset(),
    merge: c.parents.length > 1,
    files: c.files.map((f) => ({
      path: f.path,
      additions: f.additions,
      deletions: f.deletions,
    })),
  }));
  const oldest = Math.min(...recent.map((e) => e.time), Math.floor(Date.now() / 1000));
  const entries = [...recent, ...olderHistory(repo, oldest, recent)]
    .filter((e) => options.since === null || e.time >= options.since)
    .sort((a, b) => b.time - a.time);

  const authors = new Map<string, AuthorStats>();
  const days = new Map<string, number>();
  const files = new Map<string, { commits: number; additions: number; deletions: number }>();
  const extensions = new Map<string, { additions: number; deletions: number }>();
  const punchCard = Array.from({ length: 7 }, () => Array<number>(24).fill(0));
  let additions = 0;
  let deletions = 0;
  let merges = 0;
  let lineCommits = 0;

  for (const e of entries) {
    const local = new Date((e.time + e.offset * 60) * 1000);
    const key = `${local.getUTCFullYear()}-${pad(local.getUTCMonth() + 1)}-${pad(local.getUTCDate())}`;
    days.set(key, (days.get(key) ?? 0) + 1);
    punchCard[(local.getUTCDay() + 6) % 7][local.getUTCHours()]++;
    const id = e.email.toLowerCase();
    const author = authors.get(id) ?? {
      name: e.name,
      email: id,
      commit: e.id,
      commits: 0,
      additions: 0,
      deletions: 0,
      first: e.time,
      last: e.time,
    };
    authors.set(id, author);
    author.commits++;
    author.first = Math.min(author.first, e.time);
    author.last = Math.max(author.last, e.time);
    if (e.merge) {
      merges++;
      continue;
    }
    lineCommits++;
    for (const f of e.files) {
      author.additions += f.additions;
      author.deletions += f.deletions;
      additions += f.additions;
      deletions += f.deletions;
      const file = files.get(f.path) ?? { commits: 0, additions: 0, deletions: 0 };
      files.set(f.path, file);
      file.commits++;
      file.additions += f.additions;
      file.deletions += f.deletions;
      const name = f.path.split('/').pop() ?? f.path;
      const dot = name.lastIndexOf('.');
      const ext = dot > 0 ? name.slice(dot + 1).toLowerCase() : name;
      const stats = extensions.get(ext) ?? { additions: 0, deletions: 0 };
      extensions.set(ext, stats);
      stats.additions += f.additions;
      stats.deletions += f.deletions;
    }
  }

  const times = entries.map((e) => e.time);
  return {
    commits: entries.length,
    merges,
    first: times.length ? Math.min(...times) : null,
    last: times.length ? Math.max(...times) : null,
    activeDays: days.size,
    additions,
    deletions,
    lineCommits,
    truncated: false,
    authors: [...authors.values()].sort(
      (a, b) => b.commits - a.commits || a.name.localeCompare(b.name),
    ),
    days: [...days]
      .map(([date, count]) => ({ date, count }))
      .sort((a, b) => a.date.localeCompare(b.date)),
    punchCard,
    files: [...files]
      .map(([path, f]) => ({ path, ...f }))
      .sort((a, b) => b.commits - a.commits || a.path.localeCompare(b.path))
      .slice(0, 15),
    extensions: [...extensions]
      .filter(([, s]) => s.additions + s.deletions > 0)
      .map(([extension, s]) => ({ extension, ...s }))
      .sort((a, b) => b.additions + b.deletions - (a.additions + a.deletions))
      .slice(0, 8),
    elapsedMs: Math.round(performance.now() - started),
  };
}

const WEEK = 7 * DAY;

/** Branches comparées à la branche de référence (même logique que le moteur Rust). */
export function demoBranchStats(repo: DemoRepo, options: BranchStatsOptions): BranchStatsReport {
  const started = performance.now();
  const baseName =
    ['main', 'master', 'develop', 'trunk'].find((n) => repo.branches.has(n)) ?? repo.head.branch;
  const baseTip = baseName ? repo.branches.get(baseName) : undefined;
  if (!baseName || !baseTip) return { base: null, branches: [], truncated: false, elapsedMs: 0 };
  const baseCommits = walk(repo, [baseTip]);
  const baseSet = new Set(baseCommits.map((c) => c.id));

  const refs: { name: string; kind: 'local' | 'remote'; tip: string }[] = [
    ...[...repo.branches].map(([name, tip]) => ({ name, kind: 'local' as const, tip })),
  ];
  if (options.remotes) {
    for (const [name, tip] of repo.remoteBranches) {
      const short = name.slice(name.indexOf('/') + 1);
      if (!name.endsWith('/HEAD') && !repo.branches.has(short)) {
        refs.push({ name, kind: 'remote', tip });
      }
    }
  }

  const now = Math.floor(Date.now() / 1000);
  const weekCount =
    options.since === null
      ? 26
      : Math.min(53, Math.max(1, Math.ceil((now - options.since) / WEEK)));
  const windowStart = now - weekCount * WEEK;
  const inPeriod = (c: DemoCommit) => options.since === null || c.author.time >= options.since;

  const branches: BranchStats[] = refs.map(({ name, kind, tip }) => {
    const commits = walk(repo, [tip]);
    const set = new Set(commits.map((c) => c.id));
    const isBase = kind === 'local' && name === baseName;
    const own = (isBase ? commits : commits.filter((c) => !baseSet.has(c.id))).filter(inPeriod);
    const weeks = Array<number>(weekCount).fill(0);
    for (const c of own) {
      if (c.author.time < windowStart || c.author.time > now) continue;
      weeks[Math.min(weekCount - 1, Math.floor((c.author.time - windowStart) / WEEK))]++;
    }
    const last = repo.commits.get(tip)!;
    return {
      name,
      kind,
      current: kind === 'local' && repo.head.branch === name,
      isBase,
      commit: tip,
      last: last.author.time,
      authorName: last.author.name,
      authorEmail: last.author.email.toLowerCase(),
      ahead: commits.filter((c) => !baseSet.has(c.id)).length,
      behind: baseCommits.filter((c) => !set.has(c.id)).length,
      commits: own.length,
      authors: new Set(own.map((c) => c.author.email.toLowerCase())).size,
      weeks,
    };
  });
  branches.sort((a, b) => b.last - a.last || a.name.localeCompare(b.name));
  return {
    base: baseName,
    branches,
    truncated: false,
    elapsedMs: Math.round(performance.now() - started),
  };
}
