import { useT } from '../../i18n';
import { Select } from '../Select';
import {
  accountsForHost,
  resolveAccount,
  useAccounts,
  type AccountReason,
  type RemoteTarget,
} from '../../store/accounts';

/**
 * Liste des comptes d'un hôte pour un remote : « Automatique » (avec le compte qui sera
 * retenu et pourquoi), puis les comptes de l'hôte (★ : compte par défaut). `value` vide :
 * choix automatique.
 */
export function AccountPicker({
  target,
  value,
  onChange,
}: {
  target: RemoteTarget;
  value: string;
  onChange: (accountId: string) => void;
}) {
  const t = useT();
  const accounts = useAccounts((s) => s.accounts);
  const candidates = accountsForHost(accounts, target.host);
  const auto = resolveAccount(accounts, target);
  const reason = (r: AccountReason) =>
    r === 'organization'
      ? t('dialogs.remote.reason.organization', { owner: target.owner ?? '' })
      : r === 'repo'
        ? ''
        : t(`dialogs.remote.reason.${r}`);
  return (
    <Select
      value={candidates.some((a) => a.id === value) ? value : ''}
      disabled={!candidates.length}
      onChange={onChange}
      options={[
        {
          value: '',
          label: !target.host
            ? t('dialogs.remote.accountAutoNone')
            : auto
              ? `${t('dialogs.remote.accountAuto', { label: auto.account.label })} (${reason(auto.reason)})`
              : t('dialogs.remote.accountNone', { host: target.host }),
        },
        ...candidates.map((a) => ({
          value: a.id,
          label: `${a.label} · ${a.username}${a.isDefault ? ' ★' : ''}`,
        })),
      ]}
    />
  );
}

/**
 * Compte choisi pour un dépôt et un hôte (`''` : automatique) ; avec `remote`, celui choisi
 * pour ce remote d'abord.
 */
export const useChosenAccount = (path: string, host: string | null, remote?: string) =>
  useAccounts((s) => {
    if (!host) return '';
    const hostIds = new Set(accountsForHost(s.accounts, host).map((a) => a.id));
    const own = remote ? s.remoteAccounts[path]?.[remote] : undefined;
    if (own && hostIds.has(own)) return own;
    return (s.repoAccounts[path] ?? []).find((id) => hostIds.has(id)) ?? '';
  });
