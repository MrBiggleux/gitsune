import { motion } from 'motion/react';
import { Settings, Sparkles, Square, Undo2, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useT } from '../i18n';
import { withoutFence } from '../lib/assist';
import { backend } from '../lib/backend';
import type { AiText } from '../lib/types';
import { streamAi, useAiReady } from '../store/assist';
import { notify } from '../store/toasts';
import { Spinner } from './ui';

/** Textes propres à l'usage (hook, skill, fichier d'assistant). */
export interface AiWriteTexts {
  title: string;
  placeholder: string;
  desc: string;
  proposed: string;
  undo: string;
  failed: string;
}

/**
 * Aide IA d'un éditeur : on décrit ce que le texte doit faire (ou la modification voulue),
 * l'IA l'écrit, et il arrive dans l'éditeur au fil de l'eau. Rien n'est enregistré :
 * l'utilisateur relit, peut revenir au texte précédent, puis enregistre.
 */
export function AiWritePanel({
  texts,
  current,
  write,
  onText,
  onRunning,
  onOpenSettings,
  onClose,
}: {
  texts: AiWriteTexts;
  /** Texte actuel de l'éditeur (modèle ou contenu à modifier). */
  current: string;
  /** Lance la demande (`opId` : pour l'interrompre). */
  write: (opId: string, instruction: string, current: string) => Promise<AiText>;
  onText: (text: string) => void;
  /** Rédaction en cours : l'éditeur passe en lecture seule. */
  onRunning: (running: boolean) => void;
  /** Aides IA non configurées : ouvre Réglages › IA. */
  onOpenSettings: () => void;
  onClose: () => void;
}) {
  const t = useT();
  const ready = useAiReady();
  const [instruction, setInstruction] = useState('');
  const [running, setRunning] = useState<string | null>(null);
  // Texte d'avant la proposition, pour « Revenir au texte précédent ».
  const [before, setBefore] = useState<string | null>(null);
  const job = useRef<string | null>(null);
  useEffect(() => {
    return () => {
      if (job.current) void backend.aiCancel(job.current);
    };
  }, []);

  const generate = async () => {
    if (running || !instruction.trim()) return;
    const opId = crypto.randomUUID();
    const previous = current;
    job.current = opId;
    setRunning(opId);
    onRunning(true);
    try {
      const result = await streamAi(
        (op) => write(op, instruction, previous),
        (text) => onText(withoutFence(text)),
        opId,
      );
      const proposed = withoutFence(result.text);
      if (proposed) {
        onText(proposed.endsWith('\n') ? proposed : `${proposed}\n`);
        setBefore(previous);
      } else {
        onText(previous);
      }
    } catch (error) {
      onText(previous);
      notify.error(texts.failed, error);
    } finally {
      job.current = null;
      setRunning(null);
      onRunning(false);
    }
  };

  return (
    // Astuce React : `motion.div` anime l'ouverture (hauteur `auto` comprise).
    <motion.div
      className="hook-ai"
      initial={{ opacity: 0, height: 0 }}
      animate={{ opacity: 1, height: 'auto' }}
      exit={{ opacity: 0, height: 0 }}
      transition={{ duration: 0.16 }}
    >
      <div className="hook-ai-head">
        <Sparkles size={14} />
        <span className="grow">{texts.title}</span>
        <button
          type="button"
          className="icon-btn small"
          title={t('assist.write.close')}
          aria-label={t('assist.write.close')}
          disabled={!!running}
          onClick={onClose}
        >
          <X size={14} />
        </button>
      </div>
      {!ready ? (
        <div className="hook-ai-setup">
          <span className="grow faint">{t('assist.write.setup')}</span>
          <button type="button" className="btn small" onClick={onOpenSettings}>
            <Settings size={14} /> {t('assist.write.openSettings')}
          </button>
        </div>
      ) : (
        <>
          <form
            className="hook-ai-form"
            onSubmit={(e) => {
              e.preventDefault();
              void generate();
            }}
          >
            <textarea
              className="textarea"
              rows={2}
              autoFocus
              value={instruction}
              placeholder={texts.placeholder}
              aria-label={texts.title}
              disabled={!!running}
              onChange={(e) => setInstruction(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
                  e.preventDefault();
                  void generate();
                }
              }}
            />
            {running ? (
              <button
                type="button"
                className="btn small"
                title={t('assist.write.writing')}
                onClick={() => void backend.aiCancel(running)}
              >
                <Square size={11} /> {t('assist.write.stop')}
              </button>
            ) : (
              <button type="submit" className="btn small primary" disabled={!instruction.trim()}>
                <Sparkles size={14} /> {t('assist.write.generate')}
              </button>
            )}
          </form>
          {running ? (
            <p className="faint hook-ai-note">
              <Spinner size={12} /> {t('assist.write.writing')}
            </p>
          ) : before !== null ? (
            <div className="hook-ai-proposed">
              <span className="grow">{texts.proposed}</span>
              <button
                type="button"
                className="btn small ghost"
                onClick={() => {
                  onText(before);
                  setBefore(null);
                }}
              >
                <Undo2 size={14} /> {texts.undo}
              </button>
            </div>
          ) : (
            <p className="faint hook-ai-note">{texts.desc}</p>
          )}
        </>
      )}
    </motion.div>
  );
}
