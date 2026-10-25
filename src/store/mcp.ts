import { backend } from '../lib/backend';
import { useSettings, type SettingsState } from './settings';

/**
 * Serveur MCP réellement actif : le réglage « Serveur MCP » et les fonctions IA affichées
 * (les éteindre coupe aussi le serveur). Le moteur le lit dans `mcp.json` au lancement du
 * serveur par un assistant : le fichier suit ce réglage.
 */
const effective = (s: Pick<SettingsState, 'aiEnabled' | 'mcpServer'>) => s.aiEnabled && s.mcpServer;

export function initMcpSync() {
  let written: boolean | null = null;
  const sync = (value: boolean) => {
    if (value === written) return;
    written = value;
    backend.setMcpEnabled(value).catch(() => {
      written = null;
    });
  };
  // État du fichier d'abord : rien n'est écrit s'il est déjà à jour.
  backend.mcpInfo().then(
    (info) => {
      written ??= info.enabled;
      sync(effective(useSettings.getState()));
    },
    () => {},
  );
  useSettings.subscribe((s) => {
    if (written !== null) sync(effective(s));
  });
}
