import { useEffect } from 'react';
import { appLog, errorForLog } from '../lib/appLog';
import { backend } from '../lib/backend';
import { startJumpList } from '../lib/jumpList';
import { isWindows } from '../lib/platform';
import { useSettings } from '../store/settings';

/**
 * Jump List de Windows selon le réglage : tenue à jour s'il est actif, vidée sinon (ce qui
 * fait aussi revenir les entrées que l'utilisateur en avait retirées).
 */
export function useJumpList() {
  const enabled = useSettings((s) => s.jumpList);

  useEffect(() => {
    if (!isWindows) return;
    if (enabled) return startJumpList();
    backend.setJumpList(null).catch((error) => appLog.warn(`Jump List : ${errorForLog(error)}`));
  }, [enabled]);
}
