import { motion } from 'motion/react';
import { Settings, Sparkles, Square, Undo2, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useT } from '../../i18n';
import { promptLanguage, withoutFence } from '../../lib/assist';
import { backend } from '../../lib/backend';
import { useAiReady } from '../../store/assist';
import { useSettings } from '../../store/settings';
import { notify } from '../../store/toasts';
import { Spinner } from '../ui';

/**
 * Aide IA de l'éditeur de hooks : on décrit ce que le hook doit faire (ou la modification
 * voulue), Claude écrit le script, qui arrive dans l'éditeur au fil de l'eau. Rien n'est
 * enregistré : l'utilisateur relit, peut revenir au script précédent, puis enregistre.
 */
export function HookAiPanel({
  hook,
  params,
  script,
  onScript,
  onRunning,
  onOpenSettings,
  onClose,
}: {
  hook: string;
  /** Paramètres du hook (aide affichée au-dessus de l'éditeur). */
  params: string;
  script: string;
  onScript: (text: string) => void;
  /** Rédaction en cours : l'éditeur passe en lecture seule. */
  onRunning: (running: boolean) => void;
  /** Aides IA non configurées : ouvre Réglages › IA. */
  onOpenSettings: () => void;
  onClose: () => void;
}) {
  const t = useT();
  const ready = useAiReady();
  const model = useSettings((s) => s.aiModel);
  const language = useSettings((s) => s.language);
  const [instruction, setInstruction] = useState('');
  const [running, setRunning] = useState<string | null>(null);
  // Script d'avant la proposition, pour « Revenir au script précédent ».
  const [before, setBefore] = useState<string | null>(null);
  const current = useRef<string | null>(null);
  useEffect(() => {
    return () => {
      if (current.current) void backend.aiCancel(current.current);
    };
  }, []);

  const generate = async () => {
    if (running || !instruction.trim()) return;
    const opId = crypto.randomUUID();
    const previous = script;
    current.current = opId;
    setRunning(opId);
    onRunning(true);
    let text = '';
    const stop = backend.onAiChunk((chunk) => {
      if (chunk.opId !== opId) return;
      text += chunk.text;
      onScript(withoutFence(text));
    });
    try {
      const result = await backend.aiHookScript(
        {
          model,
          language: promptLanguage(language),
          hook,
          params,
          script: previous,
          instruction,
        },
        opId,
      );
      const proposed = withoutFence(result.text);
      if (proposed) {
        onScript(proposed.endsWith('\n') ? proposed : `${proposed}\n`);
        setBefore(previous);
      } else {
        onScript(previous);
      }
    } catch (error) {
      onScript(previous);
      notify.error(t('assist.hook.failed'), error);
    } finally {
      stop();
      current.current = null;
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
        <span className="grow">{t('assist.hook.title')}</span>
        <button
          type="button"
          className="icon-btn small"
          title={t('assist.hook.close')}
          aria-label={t('assist.hook.close')}
          disabled={!!running}
          onClick={onClose}
        >
          <X size={14} />
        </button>
      </div>
      {!ready ? (
        <div className="hook-ai-setup">
          <span className="grow faint">{t('assist.hook.setup')}</span>
          <button type="button" className="btn small" onClick={onOpenSettings}>
            <Settings size={14} /> {t('assist.hook.openSettings')}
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
              placeholder={t('assist.hook.placeholder')}
              aria-label={t('assist.hook.title')}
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
                title={t('assist.hook.writing')}
                onClick={() => void backend.aiCancel(running)}
              >
                <Square size={11} /> {t('assist.hook.stop')}
              </button>
            ) : (
              <button type="submit" className="btn small primary" disabled={!instruction.trim()}>
                <Sparkles size={14} /> {t('assist.hook.generate')}
              </button>
            )}
          </form>
          {running ? (
            <p className="faint hook-ai-note">
              <Spinner size={12} /> {t('assist.hook.writing')}
            </p>
          ) : before !== null ? (
            <div className="hook-ai-proposed">
              <span className="grow">{t('assist.hook.proposed')}</span>
              <button
                type="button"
                className="btn small ghost"
                onClick={() => {
                  onScript(before);
                  setBefore(null);
                }}
              >
                <Undo2 size={14} /> {t('assist.hook.undo')}
              </button>
            </div>
          ) : (
            <p className="faint hook-ai-note">{t('assist.hook.desc')}</p>
          )}
        </>
      )}
    </motion.div>
  );
}
