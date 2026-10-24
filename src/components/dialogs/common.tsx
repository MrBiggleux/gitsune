import { ChevronDown } from 'lucide-react';
import { useT } from '../../i18n';
import { providerName, useAccounts } from '../../store/accounts';
import type { Account, ProviderKind } from '../../lib/types';
import { openMenuBelow } from '../Menu';
import { Avatar } from '../ui';

import azureLogo from '../../assets/providers/azure.svg';
import bitbucketLogo from '../../assets/providers/bitbucket.svg';
import gitLogo from '../../assets/providers/git.svg';
import gitlabLogo from '../../assets/providers/gitlab.svg';

/** Logos des hébergeurs (voir assets/providers/README.md) ; GitHub suit la couleur du texte. */
const LOGOS: Record<Exclude<ProviderKind, 'github'>, string> = {
  azure: azureLogo,
  gitlab: gitlabLogo,
  bitbucket: bitbucketLogo,
  generic: gitLogo,
};

const GITHUB_PATH =
  'M12 .297c-6.63 0-12 5.373-12 12 0 5.303 3.438 9.8 8.205 11.385.6.113.82-.258.82-.577 0-.285-.01-1.04-.015-2.04-3.338.724-4.042-1.61-4.042-1.61C4.422 18.07 3.633 17.7 3.633 17.7c-1.087-.744.084-.729.084-.729 1.205.084 1.838 1.236 1.838 1.236 1.07 1.835 2.809 1.305 3.495.998.108-.776.417-1.305.76-1.605-2.665-.3-5.466-1.332-5.466-5.93 0-1.31.465-2.38 1.235-3.22-.135-.303-.54-1.523.105-3.176 0 0 1.005-.322 3.3 1.23.96-.267 1.98-.399 3-.405 1.02.006 2.04.138 3 .405 2.28-1.552 3.285-1.23 3.285-1.23.645 1.653.24 2.873.12 3.176.765.84 1.23 1.91 1.23 3.22 0 4.61-2.805 5.625-5.475 5.92.42.36.81 1.096.81 2.22 0 1.606-.015 2.896-.015 3.286 0 .315.21.69.825.57C20.565 22.092 24 17.592 24 12.297c0-6.627-5.373-12-12-12';

/** Logo d'un hébergeur, à la taille demandée. */
export function ProviderMark({
  provider,
  size = 18,
  title,
}: {
  provider: ProviderKind;
  size?: number;
  /** Infobulle (par défaut : nom de l'hébergeur) ; `null` : aucune, celle du bouton parent. */
  title?: string | null;
}) {
  return (
    <span
      className={`provider-mark provider-${provider}`}
      style={{ width: size, height: size }}
      title={title === undefined ? providerName(provider) : (title ?? undefined)}
    >
      {provider === 'github' ? (
        <svg viewBox="0 0 24 24" aria-hidden>
          <path fill="currentColor" d={GITHUB_PATH} />
        </svg>
      ) : (
        <img src={LOGOS[provider]} alt="" draggable={false} />
      )}
    </span>
  );
}

/** Avatar d'un compte, avec la pastille de son hébergeur en médaillon. */
export function AccountAvatar({ account, size = 28 }: { account: Account; size?: number }) {
  // Après « Actualiser les infos », l'adresse de l'avatar peut rester la même (GitHub) :
  // un paramètre propre au rafraîchissement contourne le cache du navigateur.
  const stamp = useAccounts((s) => s.avatarStamps[account.id]);
  const url =
    account.avatarUrl && stamp
      ? `${account.avatarUrl}${account.avatarUrl.includes('?') ? '&' : '?'}gs=${stamp}`
      : account.avatarUrl;
  return (
    <span className="account-avatar" style={{ width: size, height: size }}>
      <Avatar name={account.label || account.username} url={url} size={size} />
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
