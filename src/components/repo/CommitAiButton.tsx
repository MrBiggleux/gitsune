import { Sparkles, Square } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useT } from '../../i18n';
import { promptLanguage, splitCommitMessage } from '../../lib/assist';
import { backend } from '../../lib/backend';
import type { ConventionRules } from '../../lib/commitConvention';
import { useAiReady } from '../../store/assist';
import { useSettings } from '../../store/settings';
import { notify } from '../../store/toasts';
import { confirm, useUi } from '../../store/ui';

/**
 * Bouton « Rédiger le message avec l'IA » de la zone de commit : le message arrive au fil
 * de l'eau dans le résumé et la description ; un second clic arrête la rédaction. Sans
 * fournisseur ni clé, il ouvre Réglages › IA.
 */
export function CommitAiButton({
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
  const ready = useAiReady();
  const model = useSettings((s) => s.aiModel);
  const language = useSettings((s) => s.language);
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
    let text = '';
    const stop = backend.onAiChunk((chunk) => {
      if (chunk.opId !== opId) return;
      text += chunk.text;
      const message = splitCommitMessage(text);
      onMessage(message.summary, message.body);
    });
    try {
      const result = await backend.aiCommitMessage(
        {
          path,
          model,
          language: promptLanguage(language),
          convention: rules && { types: rules.types, scopes: rules.scopes },
          maxSummary,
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
      stop();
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
      useUi.getState().open({ kind: 'settings', section: 'assist' });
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
}
