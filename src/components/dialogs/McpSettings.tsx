import { Copy, Plug } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useT } from '../../i18n';
import { backend } from '../../lib/backend';
import { MCP_TARGETS, mcpSnippet, type McpTarget } from '../../lib/mcp';
import type { McpInfo } from '../../lib/types';
import { useSettings } from '../../store/settings';
import { notify } from '../../store/toasts';
import { Select } from '../Select';
import { Setting, Switch } from '../ui';

/** Commande et outils du serveur, lus une fois (ils ne changent pas en cours de session). */
let infoPromise: Promise<McpInfo | null> | null = null;
const loadInfo = () => (infoPromise ??= backend.mcpInfo().catch(() => null));

/**
 * Réglages › IA › Serveur MCP : interrupteur (désactivé par défaut) et configuration à
 * donner à chaque assistant de code pour qu'il lance `gitsune --mcp`.
 */
export function McpSettings() {
  const t = useT();
  const on = useSettings((s) => s.mcpServer);
  const writeTools = useSettings((s) => s.mcpWriteTools);
  const set = useSettings((s) => s.set);
  const [info, setInfo] = useState<McpInfo | null>(null);
  const [target, setTarget] = useState<McpTarget>('claude');
  // Astuce React : la promesse partagée au niveau du module évite un appel par ouverture,
  // et `.then(setInfo)` met l'état à jour hors du corps de l'effet.
  useEffect(() => {
    void loadInfo().then(setInfo);
  }, []);
  const snippet = info ? mcpSnippet(target, info) : '';

  return (
    <>
      <h3>{t('assist.mcp.title')}</h3>
      <Setting title={t('assist.mcp.enabled')} desc={t('assist.mcp.enabledDesc')}>
        <Switch
          label={t('assist.mcp.enabled')}
          on={on}
          onChange={(mcpServer) => set({ mcpServer })}
        />
      </Setting>
      {on && (
        <Setting title={t('assist.mcp.writeTools')} desc={t('assist.mcp.writeToolsDesc')}>
          <Switch
            label={t('assist.mcp.writeTools')}
            on={writeTools}
            onChange={(mcpWriteTools) => set({ mcpWriteTools })}
          />
        </Setting>
      )}
      {on && info && (
        <div className="setting column">
          <div>
            <div>{t('assist.mcp.add')}</div>
            <div className="desc">{t(`assist.mcp.targets.${target}.desc`)}</div>
          </div>
          <div className="input-row">
            <Select<McpTarget>
              className="settings-select ai-select"
              value={target}
              onChange={setTarget}
              aria-label={t('assist.mcp.add')}
              options={MCP_TARGETS.map((value) => ({
                value,
                label: t(`assist.mcp.targets.${value}.name`),
              }))}
            />
            <span className="grow" />
            <button
              type="button"
              className="btn"
              onClick={() => {
                void navigator.clipboard.writeText(snippet);
                notify.flash(t('assist.mcp.copied'));
              }}
            >
              <Copy size={14} /> {t('assist.mcp.copy')}
            </button>
          </div>
          <pre className="mcp-snippet mono">{snippet}</pre>
          <div className="desc faint">
            <Plug size={12} /> {t('assist.mcp.tools')}{' '}
            {info.tools.map((tool, i) => (
              <span key={tool}>
                {i > 0 && ', '}
                <code>{tool}</code>
              </span>
            ))}
          </div>
          {writeTools && (
            <div className="desc faint">
              <Plug size={12} /> {t('assist.mcp.writeToolsList')}{' '}
              {info.writeToolNames.map((tool, i) => (
                <span key={tool}>
                  {i > 0 && ', '}
                  <code>{tool}</code>
                </span>
              ))}
            </div>
          )}
        </div>
      )}
    </>
  );
}
