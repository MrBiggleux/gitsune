/**
 * Moteur de démo : assistant (agents de code locaux) simulé. Chaque demande déroule un tour
 * scripté — réflexion, plan, lectures, demande d'autorisation avec un diff, puis réponse en
 * flux — avec de petites pauses, pour montrer le panneau comme avec Copilot CLI ou Claude
 * Code. Fils en mémoire, par dépôt.
 */
import type {
  AgentEvent,
  AgentKind,
  AgentStatus,
  AssistantEntry,
  AssistantPermissionMode,
  AssistantThread,
  AssistantUpdate,
  SkillRef,
} from '../types';

interface DemoThread {
  repo: string;
  thread: AssistantThread;
  entries: AssistantEntry[];
  /** Réponse attendue à l'autorisation en cours. */
  waiting: ((optionId: string | null) => void) | null;
  /** Tour interrompu. */
  cancelled: boolean;
  /** Fichiers modifiés par l'agent dans le worktree (actions de fin de tâche). */
  changes: number;
}

const threads = new Map<string, DemoThread>();
const listeners = new Set<(update: AssistantUpdate) => void>();
let counter = 0;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

const AGENTS: AgentStatus[] = [
  { kind: 'copilot', installed: true, version: '1.0.4' },
  { kind: 'claude', installed: true, version: '2.1.12' },
];

function publish(t: DemoThread, entry: AssistantEntry | null) {
  if (entry) t.entries.push(entry);
  const update: AssistantUpdate = { repo: t.repo, thread: { ...t.thread }, entry };
  for (const listener of listeners) listener(update);
}

const event = (t: DemoThread, e: AgentEvent) =>
  publish(t, { kind: 'event', event: e, at: Date.now() });

const tool = (
  id: string,
  fields: Partial<Extract<AgentEvent, { type: 'tool' }>>,
): Extract<AgentEvent, { type: 'tool' }> => ({
  type: 'tool',
  id,
  title: null,
  kind: null,
  status: null,
  detail: null,
  diffs: null,
  output: null,
  ...fields,
});

/** Texte envoyé en morceaux, comme un agent qui écrit. */
async function stream(t: DemoThread, type: 'message' | 'thought', text: string) {
  const words = text.split(/(?<= )/);
  for (let i = 0; i < words.length; i += 3) {
    if (t.cancelled) return;
    event(t, { type, text: words.slice(i, i + 3).join('') });
    await sleep(35);
  }
}

const DIFF_OLD = `export function formatSize(bytes: number) {
  if (bytes < 1024) return \`\${bytes} o\`;
  return \`\${(bytes / 1024).toFixed(1)} Ko\`;
}
`;
const DIFF_NEW = `export function formatSize(bytes: number, locale = 'fr') {
  const units = ['o', 'Ko', 'Mo', 'Go'];
  let value = bytes;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit++;
  }
  const digits = unit === 0 ? 0 : 1;
  return \`\${value.toLocaleString(locale, { maximumFractionDigits: digits })} \${units[unit]}\`;
}
`;

/** Tour scripté de l'agent. */
async function turn(t: DemoThread, skills: string[]) {
  t.cancelled = false;
  const id = (n: string) => `${t.thread.id}-${t.entries.length}-${n}`;
  await sleep(400);
  if (!t.thread.sessionId) {
    t.thread.sessionId = `demo-${t.thread.agent}-${t.thread.id}`;
    event(t, { type: 'ready', sessionId: t.thread.sessionId, resumed: false });
  }
  await stream(
    t,
    'thought',
    skills.length
      ? `La demande cite la skill ${skills.join(', ')} : je lis son SKILL.md avant de regarder le code. `
      : 'Je commence par regarder la structure du dépôt et les fichiers concernés. ',
  );
  const plan = (done: number): AgentEvent => ({
    type: 'plan',
    entries: [
      'Lire le code existant',
      'Proposer la modification',
      'Vérifier les appels et résumer',
    ].map((content, i) => ({
      content,
      status: i < done ? 'completed' : i === done ? 'in_progress' : 'pending',
    })),
  });
  event(t, plan(0));
  const read = id('read');
  event(
    t,
    tool(read, {
      title: 'Lire src/lib/format.ts',
      kind: 'read',
      status: 'in_progress',
      detail: 'src/lib/format.ts',
    }),
  );
  await sleep(500);
  event(t, tool(read, { status: 'completed', output: DIFF_OLD }));
  const search = id('search');
  event(
    t,
    tool(search, {
      title: 'Chercher « formatSize »',
      kind: 'search',
      status: 'in_progress',
      detail: 'formatSize',
    }),
  );
  await sleep(450);
  event(
    t,
    tool(search, {
      status: 'completed',
      output: 'src/components/repo/FileList.tsx:41\nsrc/components/repo/MediaDiff.tsx:88',
    }),
  );
  if (t.cancelled) return end(t, 'cancelled');
  event(t, plan(1));
  const edit = id('edit');
  const diffs = [{ path: 'src/lib/format.ts', oldText: DIFF_OLD, newText: DIFF_NEW }];
  event(
    t,
    tool(edit, {
      title: 'Modifier src/lib/format.ts',
      kind: 'edit',
      status: 'pending',
      detail: 'src/lib/format.ts',
      diffs,
    }),
  );
  const requestId = id('perm');
  event(t, {
    type: 'permission',
    requestId,
    toolCallId: edit,
    title: 'Modifier src/lib/format.ts',
    detail: 'src/lib/format.ts',
    diffs,
    options: [
      { id: 'allow', kind: 'allow_once', name: 'Allow' },
      { id: 'always', kind: 'allow_always', name: 'Always allow edits' },
      { id: 'reject', kind: 'reject_once', name: 'Reject' },
    ],
  });
  // Mode du fil qui couvre une modification : réponse automatique, comme le moteur.
  const answer =
    t.thread.permissionMode === 'ask'
      ? await new Promise<string | null>((resolve) => (t.waiting = resolve))
      : autoAnswer(t, requestId);
  t.waiting = null;
  if (answer === null) {
    event(t, { type: 'permission-cancelled', requestId });
    return end(t, 'cancelled');
  }
  if (answer === 'reject') {
    event(t, tool(edit, { status: 'failed', output: 'Refusé par l’utilisateur.' }));
    await stream(
      t,
      'message',
      'D’accord, je ne touche pas au fichier. Dites-moi si vous préférez une autre approche (par exemple une fonction séparée pour les tailles binaires).',
    );
    return end(t, 'end_turn');
  }
  event(t, tool(edit, { status: 'completed' }));
  t.changes = 1;
  event(t, plan(2));
  const run = id('run');
  event(
    t,
    tool(run, {
      title: 'npm test -- format',
      kind: 'execute',
      status: 'in_progress',
      detail: 'npm test -- format',
    }),
  );
  await sleep(700);
  event(
    t,
    tool(run, {
      status: 'completed',
      output:
        ' ✓ src/lib/format.test.ts (6 tests) 12ms\n\n Test Files  1 passed (1)\n      Tests  6 passed (6)',
    }),
  );
  event(t, { type: 'plan', entries: (plan(3) as Extract<AgentEvent, { type: 'plan' }>).entries });
  await stream(
    t,
    'message',
    `C’est fait. \`formatSize\` gère maintenant les **Mo** et **Go**, et respecte la langue de l’interface :\n\n` +
      `- unités successives (\`o\`, \`Ko\`, \`Mo\`, \`Go\`) au lieu de s’arrêter aux Ko ;\n` +
      `- nombres formatés par \`toLocaleString\` (virgule décimale en français) ;\n` +
      `- les deux appels (\`FileList\`, \`MediaDiff\`) n’ont pas besoin de changer.\n\n` +
      `Les tests passent. Le travail est sur la branche \`${t.thread.branch ?? 'courante'}\`` +
      (t.thread.worktree ? ' du worktree : ouvrez-le pour relire et commiter.' : '.'),
  );
  end(t, 'end_turn');
}

/** Réponse donnée d'office d'après le mode du fil (« autoriser une fois »). */
function autoAnswer(t: DemoThread, requestId: string) {
  publish(t, { kind: 'answer', requestId, optionId: 'allow', auto: true, at: Date.now() });
  return 'allow';
}

function end(t: DemoThread, stopReason: string) {
  const cost = t.thread.agent === 'claude' ? 0.0187 : null;
  t.thread.busy = false;
  t.thread.costUsd += cost ?? 0;
  t.thread.updatedAt = Date.now();
  event(t, { type: 'turn-ended', stopReason, costUsd: cost });
}

function get(threadId: string) {
  const t = threads.get(threadId);
  if (!t) throw { code: 'notFound', subject: threadId };
  return t;
}

/** Masquage des secrets (le moteur passe par `redact` du kit) : forme simple pour la démo. */
const maskDemo = (text: string) =>
  text.replace(/\b(password|passwd|pwd|token|secret|api[_-]?key)(\s*[=:]\s*)\S+/gi, '$1$2••••••');

function send(t: DemoThread, prompt: string, skills: SkillRef[]) {
  if (t.thread.busy) throw { code: 'locked', subject: t.thread.title };
  t.thread.live = true;
  t.thread.busy = true;
  t.thread.updatedAt = Date.now();
  const names = skills.map((s) => s.name);
  const text = maskDemo(prompt);
  publish(t, {
    kind: 'user',
    text,
    at: Date.now(),
    ...(names.length ? { skills: names } : {}),
    ...(text !== prompt ? { masked: true } : {}),
  });
  void turn(t, names);
  return { ...t.thread };
}

/** Méthodes du moteur de démo pour l'assistant. */
export const demoAssistant = {
  async assistantAgents() {
    return AGENTS.map((a) => ({ ...a }));
  },
  async assistantThreads(path: string) {
    return [...threads.values()]
      .filter((t) => t.repo === path)
      .map((t) => ({ ...t.thread }))
      .sort((a, b) => b.updatedAt - a.updatedAt);
  },
  async assistantTranscript(_path: string, threadId: string) {
    return [...get(threadId).entries];
  },
  async assistantStart(
    path: string,
    agent: AgentKind,
    prompt: string,
    skills: SkillRef[],
    isolate: boolean,
    permissionMode: AssistantPermissionMode,
  ) {
    counter++;
    const id = `${Date.now().toString(16)}${counter}`.slice(-12).padStart(12, '0');
    const short = id.slice(0, 8);
    const name = path.split('/').filter(Boolean).pop() ?? 'repo';
    const parent = path.split('/').slice(0, -1).join('/');
    const worktree = isolate ? `${parent}/${name}.worktrees/assistant-${short}` : null;
    const thread: AssistantThread = {
      id,
      agent,
      title:
        maskDemo(prompt)
          .split('\n')
          .find((l) => l.trim())
          ?.trim()
          .slice(0, 80) ?? '',
      createdAt: Date.now(),
      updatedAt: Date.now(),
      cwd: worktree ?? path,
      worktree,
      branch: isolate ? `assistant/${short}` : null,
      base: null,
      sessionId: null,
      costUsd: 0,
      permissionMode,
      live: false,
      busy: false,
    };
    const t: DemoThread = {
      repo: path,
      thread,
      entries: [],
      waiting: null,
      cancelled: false,
      changes: 0,
    };
    threads.set(id, t);
    return send(t, prompt, skills);
  },
  async assistantSend(_path: string, threadId: string, prompt: string, skills: SkillRef[]) {
    return send(get(threadId), prompt, skills);
  },
  async assistantPermission(_path: string, threadId: string, requestId: string, optionId: string) {
    const t = get(threadId);
    publish(t, { kind: 'answer', requestId, optionId, at: Date.now() });
    t.waiting?.(optionId);
  },
  async assistantPermissionMode(_path: string, threadId: string, mode: AssistantPermissionMode) {
    const t = get(threadId);
    t.thread.permissionMode = mode;
    publish(t, null);
    // Demande en attente (une modification) que le nouveau mode couvre : réponse aussitôt.
    if (mode !== 'ask' && t.waiting) {
      const pending = [...t.entries]
        .reverse()
        .find((e) => e.kind === 'event' && e.event.type === 'permission');
      if (pending?.kind === 'event' && pending.event.type === 'permission')
        t.waiting(autoAnswer(t, pending.event.requestId));
    }
    return { ...t.thread };
  },
  async assistantCancel(threadId: string) {
    const t = get(threadId);
    t.cancelled = true;
    t.waiting?.(null);
  },
  async assistantStop(_path: string, threadId: string) {
    const t = get(threadId);
    t.cancelled = true;
    t.waiting?.(null);
    t.thread.live = false;
    t.thread.busy = false;
    publish(t, null);
  },
  async assistantWork(_path: string, threadId: string) {
    const t = get(threadId);
    return { exists: !!t.thread.worktree, changes: t.changes, commits: 0 };
  },
  async assistantDelete(
    _path: string,
    threadId: string,
    _removeWorktree: boolean,
    _discard: boolean,
  ) {
    const t = threads.get(threadId);
    if (!t) return;
    t.cancelled = true;
    t.waiting?.(null);
    threads.delete(threadId);
  },
  onAssistant(listener: (update: AssistantUpdate) => void) {
    listeners.add(listener);
    return () => void listeners.delete(listener);
  },
};
