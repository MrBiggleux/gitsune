import { backend } from '../lib/backend';
import { useSettings, type SettingsState } from './settings';

/**
 * Serveur MCP réellement actif : le réglage « Serveur MCP » et les fonctions IA affichées
 * (les éteindre coupe aussi le serveur) ; ses outils d'écriture en plus, sur leur propre
 * réglage. Le moteur le lit dans `mcp.json` au lancement du serveur par un assistant, et
 * publie ou retire le pont des outils d'écriture : le fichier suit ces réglages.
 */
const effective = (s: Pick<SettingsState, 'aiEnabled' | 'mcpServer' | 'mcpWriteTools'>) => {
  const enabled = s.aiEnabled && s.mcpServer;
  return { enabled, writeTools: enabled && s.mcpWriteTools };
};

type Written = ReturnType<typeof effective>;
const same = (a: Written | null, b: Written) =>
  !!a && a.enabled === b.enabled && a.writeTools === b.writeTools;

export function initMcpSync() {
  let written: Written | null = null;
  let known = false;
  const sync = (value: Written) => {
    if (same(written, value)) return;
    written = value;
    backend.setMcpSettings(value.enabled, value.writeTools).catch(() => {
      written = null;
    });
  };
  // État du fichier d'abord : rien n'est écrit s'il est déjà à jour.
  backend.mcpInfo().then(
    (info) => {
      known = true;
      written ??= { enabled: info.enabled, writeTools: info.writeTools };
      sync(effective(useSettings.getState()));
    },
    () => {},
  );
  useSettings.subscribe((s) => {
    if (known) sync(effective(s));
  });
}
