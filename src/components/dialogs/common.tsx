import { ChevronDown } from 'lucide-react';
import { useT } from '../../i18n';
import { providerName } from '../../store/accounts';
import type { Account, ProviderKind } from '../../lib/types';
import { openMenuBelow } from '../Menu';
import { Avatar } from '../ui';

const PROVIDER_LETTERS: Record<ProviderKind, string> = {
  github: 'GH',
  azure: 'AZ',
  gitlab: 'GL',
  bitbucket: 'BB',
  generic: 'G',
};

/** Pastille d'hébergeur (lettres sur une couleur du thème, pas de logo de marque). */
export function ProviderMark({ provider, size = 18 }: { provider: ProviderKind; size?: number }) {
  return (
    <span
      className={`provider-mark provider-${provider}`}
      style={{ width: size, height: size, fontSize: size * 0.42 }}
      title={providerName(provider)}
    >
      {PROVIDER_LETTERS[provider]}
    </span>
  );
}

/** Avatar d'un compte, avec la pastille de son hébergeur en médaillon. */
export function AccountAvatar({ account, size = 28 }: { account: Account; size?: number }) {
  return (
    <span className="account-avatar" style={{ width: size, height: size }}>
      <Avatar name={account.label || account.username} url={account.avatarUrl} size={size} />
      <ProviderMark provider={account.provider} size={Math.round(size * 0.55)} />
    </span>
  );
}

/** Sélecteur de compte : bouton qui ouvre un menu des comptes. */
export function AccountPicker({
  accounts,
  value,
  onChange,
}: {
  accounts: Account[];
  value: string | null;
  onChange: (id: string) => void;
}) {
  const t = useT();
  const current = accounts.find((a) => a.id === value);
  return (
    <button
      type="button"
      className="account-picker"
      onClick={(e) =>
        openMenuBelow(
          e.currentTarget,
          accounts.map((a) => ({
            label: `${a.label} — ${a.username}@${a.host}`,
            icon: <ProviderMark provider={a.provider} size={16} />,
            onClick: () => onChange(a.id),
          })),
        )
      }
    >
      {current ? (
        <>
          <AccountAvatar account={current} size={24} />
          <span className="account-picker-text">
            <span className="account-picker-label">{current.label}</span>
            <span className="account-picker-sub">
              {current.username} · {providerName(current.provider)}
            </span>
          </span>
        </>
      ) : (
        <span className="account-picker-text muted">{t('dialogs.accountPicker.choose')}</span>
      )}
      <ChevronDown size={15} className="faint" />
    </button>
  );
}
