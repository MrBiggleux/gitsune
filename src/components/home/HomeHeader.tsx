import { motion } from 'motion/react';
import { Download, FolderOpen, FolderPlus, Users } from 'lucide-react';
import type { ReactNode } from 'react';
import { openRepoFolder } from '../../lib/open';
import { useAccounts } from '../../store/accounts';
import { useUi } from '../../store/ui';
import { Avatar, Kbd } from '../ui';
import { rise } from './shared';

export interface Identity {
  name: string | null;
  email: string | null;
}

const dateFmt = new Intl.DateTimeFormat('fr', { weekday: 'long', day: 'numeric', month: 'long' });

function greeting(hour: number) {
  if (hour >= 5 && hour < 12) return 'Bonjour';
  if (hour >= 12 && hour < 18) return 'Bon après-midi';
  return 'Bonsoir';
}

/** Salutation, date du jour et actions rapides. */
export function HomeHeader({ identity, compact }: { identity: Identity | null; compact: boolean }) {
  const open = useUi((s) => s.open);
  const accounts = useAccounts((s) => s.accounts);
  const now = new Date();
  const firstName = identity?.name?.trim().split(/\s+/)[0];
  const date = dateFmt.format(now);

  return (
    <motion.header className="home-header" variants={rise}>
      <div className="home-hello">
        <h1>
          {greeting(now.getHours())}
          {firstName ? (
            <>
              , <span className="home-name">{firstName}</span>
            </>
          ) : null}
        </h1>
        <p>{date.charAt(0).toUpperCase() + date.slice(1)}</p>
      </div>

      {!compact && (
        <div className="quick-actions">
          <QuickAction
            icon={<FolderOpen size={18} />}
            title="Ouvrir"
            hint={<Kbd>Ctrl O</Kbd>}
            onClick={() => void openRepoFolder()}
          />
          <QuickAction
            icon={<Download size={18} />}
            title="Cloner"
            hint={<Kbd>Ctrl Maj O</Kbd>}
            onClick={() => open({ kind: 'clone' })}
          />
          <QuickAction
            icon={<FolderPlus size={18} />}
            title="Créer"
            hint={<span className="faint">Nouveau dépôt</span>}
            onClick={() => open({ kind: 'init' })}
          />
          <QuickAction
            icon={<Users size={18} />}
            title="Comptes"
            hint={
              accounts.length ? (
                <span className="avatar-stack">
                  {accounts.slice(0, 4).map((a) => (
                    <Avatar key={a.id} name={a.label || a.username} url={a.avatarUrl} size={18} />
                  ))}
                  <span className="faint">{accounts.length}</span>
                </span>
              ) : (
                <span className="faint">Aucun compte</span>
              )
            }
            onClick={() => open({ kind: 'accounts' })}
          />
        </div>
      )}
    </motion.header>
  );
}

function QuickAction({
  icon,
  title,
  hint,
  onClick,
}: {
  icon: ReactNode;
  title: string;
  hint: ReactNode;
  onClick: () => void;
}) {
  return (
    <button type="button" className="quick-action" onClick={onClick}>
      <span className="quick-icon">{icon}</span>
      <span className="quick-text">
        <span className="quick-title">{title}</span>
        <span className="quick-hint">{hint}</span>
      </span>
    </button>
  );
}
