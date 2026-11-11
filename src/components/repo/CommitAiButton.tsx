import { ScanSearch, Sparkles, Square } from 'lucide-react';
import { memo, useEffect, useRef, useState } from 'react';
import { useT } from '../../i18n';
import { splitCommitMessage } from '../../lib/assist';
import { backend } from '../../lib/backend';
import type { ConventionRules } from '../../lib/commitConvention';
import { aiOptions, openAiSettings, streamAi, useAiEnabled, useAiReady } from '../../store/assist';
import { notify } from '../../store/toasts';
import { confirm, useUi } from '../../store/ui';

/**
 * Bouton « Rédiger le message avec l'IA » de la zone de commit : le message arrive au fil
 * de l'eau dans le résumé et la description ; un second clic arrête la rédaction. Sans
 * fournisseur ni clé, il ouvre Réglages › IA.
 */
export const CommitAiButton = memo(function CommitAiButton({
  path,
  staged,
  hasText,
  rules,
  maxSummary,
  onMessage,
}: {
  path: string;
  /** Nombre de fichiers indexés (rien à décrire sans eux). */
  staged: number;
  /** Message déjà saisi (hors modèle) : remplacé seulement après confirmation. */
  hasText: boolean;
  rules: ConventionRules | null;
  maxSummary: number;
  onMessage: (summary: string, body: string) => void;
}) {
  const t = useT();
  const enabled = useAiEnabled();
  const ready = useAiReady();
  const [running, setRunning] = useState<string | null>(null);
  // Astuce React : une ref (et non l'état) pour que le nettoyage au démontage voie la
  // rédaction en cours sans relancer l'effet à chaque changement.
  const current = useRef<string | null>(null);
  useEffect(() => {
    return () => {
      if (current.current) void backend.aiCancel(current.current);
    };
  }, []);

  const generate = async () => {
    const opId = crypto.randomUUID();
    current.current = opId;
    setRunning(opId);
    try {
      const result = await streamAi(
        (op) =>
          backend.aiCommitMessage(
            {
              path,
              ...aiOptions(),
              convention: rules && { types: rules.types, scopes: rules.scopes },
              maxSummary,
            },
            op,
          ),
        (text) => {
          const message = splitCommitMessage(text);
          onMessage(message.summary, message.body);
        },
        opId,
      );
      const message = splitCommitMessage(result.text);
      if (message.summary) onMessage(message.summary, message.body);
      if (result.truncated.length)
        notify.info(
          t('assist.commit.truncated', {
            count: result.truncated.length,
            files: result.truncated.join(', '),
          }),
        );
    } catch (error) {
      notify.error(t('assist.commit.failed'), error, { path });
    } finally {
      current.current = null;
      setRunning(null);
    }
  };

  const click = () => {
    if (running) {
      void backend.aiCancel(running);
      return;
    }
    if (!ready) {
      openAiSettings();
      return;
    }
    if (!hasText) {
      void generate();
      return;
    }
    confirm({
      title: t('assist.commit.replaceTitle'),
      message: t('assist.commit.replaceMessage'),
      confirm: t('assist.commit.replace'),
      onConfirm: () => void generate(),
    });
  };

  if (!enabled) return null;
  const title = running
    ? t('assist.commit.stop')
    : !ready
      ? t('assist.commit.setup')
      : staged
        ? t('assist.commit.generate')
        : t('assist.commit.nothingStaged');

  return (
    <button
      type="button"
      className={`icon-btn small commit-ai${running ? ' running' : ''}`}
      title={title}
      aria-label={title}
      disabled={ready && !staged && !running}
      onClick={click}
    >
      {running ? <Square size={11} /> : <Sparkles size={14} />}
    </button>
  );
});

/**
 * Bouton « Relire avec l'IA » de la zone de commit (affiché une fois un fournisseur choisi) :
 * ouvre la revue du diff indexé.
 */
export const ReviewButton = memo(function ReviewButton({
  path,
  staged,
}: {
  path: string;
  staged: number;
}) {
  const t = useT();
  const enabled = useAiEnabled();
  const ready = useAiReady();
  if (!enabled) return null;
  const title = staged ? t('assist.review.action') : t('assist.review.nothingStaged');
  return (
    <button
      type="button"
      className="btn small ghost commit-review"
      title={title}
      aria-label={title}
      disabled={!staged}
      onClick={() =>
        ready ? useUi.getState().open({ kind: 'ai-review', path }) : openAiSettings()
      }
    >
      <ScanSearch size={14} />
    </button>
  );
});
