import type { AuthorStats, RepoStats, RepoStatsOptions } from '../types';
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

/** Commits atteignables depuis HEAD (ou toutes les branches), hors remises. */
function reachable(repo: DemoRepo, all: boolean): DemoCommit[] {
  const starts = all
    ? [
        ...repo.branches.values(),
        ...repo.remoteBranches.values(),
        ...[...repo.tags.values()].map((t) => t.target),
      ]
    : [repo.head.branch ? repo.branches.get(repo.head.branch) : repo.head.commit].filter(
        (c): c is string => !!c,
      );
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
  const recent: Entry[] = reachable(repo, options.allBranches).map((c) => ({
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
