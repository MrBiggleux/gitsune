import { create } from 'zustand';
import { t } from '../i18n';
import { isEngineError, type EngineError } from '../i18n/errors';
import { repoAccount } from '../lib/actions';
import { backend } from '../lib/backend';
import { otherLineOf, parseAiReview, type AiFinding, type AiReview } from '../lib/prReview';
import type { FileViewed, NewReviewComment, PrDetail, ReviewEvent } from '../lib/types';
import { aiOptions, streamAi } from './assist';
import { useRepos } from './repos';
import { useReviewViewed } from './reviewViewed';
import { notify } from './toasts';

/** Commentaire de ligne en attente (envoyé avec la revue) ; `finding` : repris de l'IA. */
export interface PendingComment extends NewReviewComment {
  id: string;
  finding?: string;
}

/** Revue de l'IA en cours ou reçue. */
export interface AiState {
  running: boolean;
  opId: string | null;
  /** Texte reçu (JSON en cours d'écriture) : sa longueur sert d'indicateur d'avancement. */
  received: number;
  review: AiReview | null;
  /** Réponse illisible (pas de JSON) : texte brut, montré tel quel. */
  raw: string | null;
  truncated: string[];
  /** Remarques écartées ou reprises dans la revue. */
  handled: string[];
}

export interface PrReviewData {
  detail: PrDetail | null;
  loading: boolean;
  error: EngineError | null;
  pending: PendingComment[];
  submitting: boolean;
  ai: AiState;
}

const NO_AI: AiState = {
  running: false,
  opId: null,
  received: 0,
  review: null,
  raw: null,
  truncated: [],
  handled: [],
};

const empty = (): PrReviewData => ({
  detail: null,
  loading: false,
  error: null,
  pending: [],
  submitting: false,
  ai: NO_AI,
});

export const reviewKey = (path: string, number: number) => `${path}#${number}`;

const asError = (error: unknown): EngineError =>
  isEngineError(error) ? error : { code: 'unknown', detail: String(error) };

interface PrReviewState {
  reviews: Record<string, PrReviewData>;
  load: (path: string, number: number) => Promise<void>;
  addPending: (path: string, number: number, comment: Omit<PendingComment, 'id'>) => void;
  updatePending: (path: string, number: number, id: string, body: string) => void;
  removePending: (path: string, number: number, id: string) => void;
  submit: (path: string, number: number, event: ReviewEvent, body: string) => Promise<boolean>;
  reply: (path: string, number: number, threadId: string, body: string) => Promise<boolean>;
  resolve: (path: string, number: number, threadId: string, resolved: boolean) => Promise<void>;
  /** Diff d'un fichier que l'hébergeur ne donne pas (trop gros), calculé dans la copie. */
  loadPatch: (path: string, number: number, file: string) => Promise<void>;
  /** Marque un fichier « vu » (chez l'hébergeur s'il le garde, sinon sur ce poste). */
  setViewed: (path: string, number: number, file: string, viewed: boolean) => Promise<void>;
  comment: (path: string, number: number, body: string) => Promise<boolean>;
  runAi: (path: string, number: number) => Promise<void>;
  cancelAi: (path: string, number: number) => void;
  /** Reprend une remarque de l'IA comme commentaire en attente (modifiable). */
  acceptFinding: (path: string, number: number, finding: AiFinding) => void;
  dismissFinding: (path: string, number: number, id: string) => void;
}

let serial = 0;

/**
 * Revue des pull requests, par PR : détail lu chez l'hébergeur, commentaires de ligne en
 * attente (gardés tant que la revue n'est pas envoyée, même en changeant de vue), revue de
 * l'IA. Rien n'est publié sans geste explicite.
 */
export const usePrReview = create<PrReviewState>()((set, get) => {
  const data = (path: string, number: number) => get().reviews[reviewKey(path, number)] ?? empty();
  const patch = (
    path: string,
    number: number,
    p: Partial<PrReviewData> | ((d: PrReviewData) => Partial<PrReviewData>),
  ) =>
    set((s) => {
      const key = reviewKey(path, number);
      const current = s.reviews[key] ?? empty();
      return {
        reviews: {
          ...s.reviews,
          [key]: { ...current, ...(typeof p === 'function' ? p(current) : p) },
        },
      };
    });
  const patchDetail = (path: string, number: number, change: (d: PrDetail) => PrDetail) =>
    patch(path, number, (d) => (d.detail ? { detail: change(d.detail) } : {}));
  const account = (path: string) => repoAccount(path) ?? undefined;

  return {
    reviews: {},

    async load(path, number) {
      patch(path, number, { loading: true, error: null });
      try {
        const detail = await backend.prDetail(path, number, account(path));
        patch(path, number, { detail, loading: false });
      } catch (error) {
        patch(path, number, { loading: false, error: asError(error) });
      }
    },

    addPending(path, number, comment) {
      patch(path, number, (d) => ({
        pending: [...d.pending, { ...comment, id: `pending-${++serial}` }],
      }));
    },
    updatePending(path, number, id, body) {
      patch(path, number, (d) => ({
        pending: d.pending.map((c) => (c.id === id ? { ...c, body } : c)),
      }));
    },
    removePending(path, number, id) {
      patch(path, number, (d) => ({ pending: d.pending.filter((c) => c.id !== id) }));
    },

    async submit(path, number, event, body) {
      const { detail, pending } = data(path, number);
      if (!detail) return false;
      patch(path, number, { submitting: true });
      try {
        await backend.prSubmitReview(
          path,
          number,
          {
            event,
            body,
            commitId: detail.headSha,
            comments: pending.map(
              ({ path: file, line, startLine, side, otherLine, body: text }) => ({
                path: file,
                line,
                startLine: startLine ?? null,
                side,
                otherLine: otherLine ?? null,
                body: text,
              }),
            ),
          },
          account(path),
        );
        patch(path, number, { submitting: false, pending: [] });
        notify.success(t(`review.submitted.${event}`, { number }));
        // Détail et liste relus : décision, relecteurs et nouveaux fils à jour.
        void get().load(path, number);
        const filter = useRepos.getState().repos[path]?.prFilter ?? 'open';
        void useRepos.getState().loadPullRequests(path, repoAccount(path), filter);
        return true;
      } catch (error) {
        // La revue en attente est gardée : rien n'est perdu.
        patch(path, number, { submitting: false });
        notify.error(t('review.submitFailed'), error);
        return false;
      }
    },

    async reply(path, number, threadId, body) {
      try {
        const reply = await backend.prReply(path, number, threadId, body, account(path));
        patchDetail(path, number, (d) => ({
          ...d,
          threads: d.threads.map((th) =>
            th.id === threadId ? { ...th, comments: [...th.comments, reply] } : th,
          ),
        }));
        return true;
      } catch (error) {
        notify.error(t('review.replyFailed'), error);
        return false;
      }
    },

    async resolve(path, number, threadId, resolved) {
      // Affichage immédiat, rétabli en cas d'échec.
      const apply = (value: boolean) =>
        patchDetail(path, number, (d) => ({
          ...d,
          threads: d.threads.map((th) => (th.id === threadId ? { ...th, resolved: value } : th)),
        }));
      apply(resolved);
      try {
        apply(await backend.prResolveThread(path, number, threadId, resolved, account(path)));
      } catch (error) {
        apply(!resolved);
        notify.error(t(resolved ? 'review.resolveFailed' : 'review.unresolveFailed'), error);
      }
    },

    async loadPatch(path, number, file) {
      const detail = data(path, number).detail;
      if (!detail?.baseSha) return;
      try {
        const patch = await backend.prFilePatch(path, detail.baseSha, detail.headSha, file);
        patchDetail(path, number, (d) => ({
          ...d,
          files: d.files.map((f) =>
            f.path === file
              ? { ...f, patch: patch ?? null, localPatch: patch === null ? 'binary' : 'loaded' }
              : f,
          ),
        }));
      } catch (error) {
        notify.error(t('review.files.loadPatchFailed'), error);
      }
    },

    async setViewed(path, number, file, viewed) {
      const detail = data(path, number).detail;
      const target = detail?.files.find((f) => f.path === file);
      if (!detail || !target) return;
      if (!detail.features.viewedSync) {
        useReviewViewed.getState().set(reviewKey(path, number), target, viewed);
        return;
      }
      // Comme `resolve` : affichage immédiat, rétabli en cas d'échec.
      const previous = target.viewed ?? 'unviewed';
      const apply = (value: FileViewed) =>
        patchDetail(path, number, (d) => ({
          ...d,
          files: d.files.map((f) => (f.path === file ? { ...f, viewed: value } : f)),
        }));
      apply(viewed ? 'viewed' : 'unviewed');
      try {
        await backend.prSetFileViewed(path, detail.id, file, viewed, account(path));
      } catch (error) {
        apply(previous);
        notify.error(t('review.files.viewedFailed'), error);
      }
    },

    async comment(path, number, body) {
      try {
        const event = await backend.prComment(path, number, body, account(path));
        patchDetail(path, number, (d) => ({ ...d, events: [...d.events, event] }));
        return true;
      } catch (error) {
        notify.error(t('review.commentFailed'), error);
        return false;
      }
    },

    async runAi(path, number) {
      const { detail } = data(path, number);
      if (!detail || data(path, number).ai.running) return;
      const opId = crypto.randomUUID();
      patch(path, number, { ai: { ...NO_AI, running: true, opId } });
      try {
        const answer = await streamAi(
          (id) =>
            backend.aiReviewPr(
              {
                ...aiOptions(),
                title: detail.title,
                description: detail.body,
                files: detail.files.map((f) => ({
                  path: f.path,
                  patch: f.patch,
                  additions: f.additions,
                  deletions: f.deletions,
                })),
              },
              id,
            ),
          (text) => patch(path, number, (d) => ({ ai: { ...d.ai, received: text.length } })),
          opId,
        );
        if (answer.cancelled) {
          patch(path, number, { ai: NO_AI });
          return;
        }
        const review = parseAiReview(answer.text);
        patch(path, number, {
          ai: {
            ...NO_AI,
            review,
            raw: review ? null : answer.text,
            truncated: answer.truncated,
          },
        });
      } catch (error) {
        patch(path, number, { ai: NO_AI });
        notify.error(t('review.ai.failed'), error);
      }
    },

    cancelAi(path, number) {
      const { opId } = data(path, number).ai;
      if (opId) void backend.aiCancel(opId);
    },

    acceptFinding(path, number, finding) {
      const files = data(path, number).detail?.files ?? [];
      if (finding.path && finding.line)
        get().addPending(path, number, {
          path: finding.path,
          line: finding.line,
          side: finding.side,
          otherLine: otherLineOf(files, finding.path, finding.side, finding.line),
          body: finding.body,
          finding: finding.id,
        });
      get().dismissFinding(path, number, finding.id);
    },
    dismissFinding(path, number, id) {
      patch(path, number, (d) => ({ ai: { ...d.ai, handled: [...d.ai.handled, id] } }));
    },
  };
});

const EMPTY = empty();

/** Données de revue d'une PR (sélecteur étroit : seule cette PR re-rend le composant). */
export const usePrReviewData = (path: string, number: number) =>
  usePrReview((s) => s.reviews[reviewKey(path, number)] ?? EMPTY);
