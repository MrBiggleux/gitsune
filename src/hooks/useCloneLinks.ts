import { useEffect } from 'react';
import { t } from '../i18n';
import { appLog, errorForLog } from '../lib/appLog';
import { backend } from '../lib/backend';
import { parseCloneLink } from '../lib/cloneLinks';
import { reportInvalidLink, runGitsuneLink } from '../lib/gitsuneLinkActions';
import { parseGitsuneLink } from '../lib/gitsuneLinks';
import { useSettings } from '../store/settings';
import { notify } from '../store/toasts';
import { useUi } from '../store/ui';

/**
 * Liens de clonage ouverts depuis le navigateur (« Ouvrir avec GitHub Desktop »,
 * « Cloner dans… » d'Azure DevOps, liens git:) : ouvrent le dialogue de clone prérempli.
 * Liens d'action `gitsune://open|history|commit|blame|branch|commit-message` (Baku…) et
 * `gitsune://workspace|command` (Jump List de Windows) : exécutés dans l'ordre
 * (`gitsuneLinkActions.ts`). Associe aussi les protocoles de clonage à Gitsune selon le
 * réglage (Windows, Linux) ; `gitsune:` reste toujours associé.
 */
export function useCloneLinks() {
  const enabled = useSettings((s) => s.linkHandlers);

  useEffect(() => {
    backend.setLinkHandlers(enabled).catch((error) => {
      appLog.warn(`association des liens de clonage : ${errorForLog(error)}`);
      if (enabled) notify.error(t('dialogs.clone.linkHandlersFailed'), error);
    });
  }, [enabled]);

  useEffect(() => {
    const take = async () => {
      const links = await backend.takeLinks().catch(() => [] as string[]);
      if (!links.length) return;
      // Liens d'action de Gitsune d'abord, l'un après l'autre ; le reste est du clonage.
      const clones: string[] = [];
      for (const text of links) {
        const action = parseGitsuneLink(text);
        if (!action) clones.push(text);
        else if ('error' in action) reportInvalidLink(action.error);
        else await runGitsuneLink(action.link);
      }
      if (!clones.length) return;
      // Plusieurs liens d'un coup (rare) : le dernier reconnu l'emporte.
      const link = clones
        .map(parseCloneLink)
        .filter((l) => l !== null)
        .at(-1);
      if (!link) {
        notify.error(t('dialogs.clone.linkUnknown'));
        return;
      }
      useUi.getState().open({ kind: 'clone', url: link.url, branch: link.branch, origin: 'link' });
    };
    // Lien du lancement (déjà reçu), puis ceux qui arrivent pendant l'exécution.
    void take();
    return backend.onLinks(() => void take());
  }, []);
}
