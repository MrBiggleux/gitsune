import { useEffect } from 'react';
import { appLog, errorForLog } from '../lib/appLog';
import { backend } from '../lib/backend';
import { startJumpList } from '../lib/jumpList';
import { isWindows } from '../lib/platform';
import { isMac } from '../lib/shortcuts';
import { useSettings } from '../store/settings';

/**
 * Jump List de Windows ou menu du Dock de macOS selon le réglage : tenus à jour s'il est
 * actif, vidés sinon (ce qui fait aussi revenir, sous Windows, les entrées que l'utilisateur
 * avait retirées de la Jump List).
 */
export function useJumpList() {
  const enabled = useSettings((s) => s.jumpList);

  useEffect(() => {
    if (!isWindows && !isMac) return;
    if (enabled) return startJumpList();
    backend.setJumpList(null).catch((error) => appLog.warn(`Jump List : ${errorForLog(error)}`));
  }, [enabled]);
}
