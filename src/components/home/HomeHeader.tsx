import { motion } from 'motion/react';
import {
  BriefcaseBusiness,
  Download,
  FolderOpen,
  FolderPlus,
  GitPullRequest,
  Users,
} from 'lucide-react';
import type { CSSProperties, ReactNode } from 'react';
import { useLocale, useT, type MessageKey } from '../../i18n';
import { openRepoFolder } from '../../lib/open';
import { formatShortcut } from '../../lib/shortcuts';
import { useAccounts } from '../../store/accounts';
import { pendingReviews } from '../../lib/reviewWatch';
import { openMyWork, useMyWork } from '../../store/myWork';
import { openOrgPulls } from '../../store/orgPulls';
import { useUi } from '../../store/ui';
import { Avatar, Kbd } from '../ui';
import { rise } from './shared';

export interface Identity {
  name: string | null;
  email: string | null;
}

/** Salutation selon l'heure. */
function greeting(hour: number): MessageKey {
  if (hour >= 5 && hour < 12) return 'home.greeting.morning';
  if (hour >= 12 && hour < 18) return 'home.greeting.afternoon';
  return 'home.greeting.evening';
}

/** Hébergeurs du panneau des pull requests de l'organisation. */
const ORG_PROVIDERS = new Set(['github', 'gitlab', 'azure']);

/**
 * Salutation, date du jour et actions rapides : une rangée régulière sous la salutation
 * (autant de colonnes que d'actions, sur toute la largeur), qui passe à trois puis deux
 * colonnes sur un écran étroit. Accueil sans dépôt : les actions du compte à droite.
 */
export function HomeHeader({ identity, compact }: { identity: Identity | null; compact: boolean }) {
  const t = useT();
  const locale = useLocale();
  const open = useUi((s) => s.open);
  const accounts = useAccounts((s) => s.accounts);
  const now = new Date();
  const firstName = identity?.name?.trim().split(/\s+/)[0];
  const date = now.toLocaleDateString(locale, { weekday: 'long', day: 'numeric', month: 'long' });
  // Pull requests de l'organisation : avec un compte GitHub, GitLab ou Azure DevOps, même
  // sans dépôt récent.
  const hasOrg = accounts.some((a) => ORG_PROVIDERS.has(a.provider));
  const prsAction = (
    <QuickAction
      icon={<GitPullRequest size={18} />}
      title={t('home.actions.prs')}
      hint={<span className="faint">{t('home.actions.prsHint')}</span>}
      onClick={openOrgPulls}
    />
  );

  // Relectures demandées (surveillées toutes les 10 minutes, store/reviewWatch.ts) : badge.
  const reviews = useMyWork((s) => pendingReviews(s.prs).length);
  const myWorkAction = (
    <QuickAction
      icon={<BriefcaseBusiness size={18} />}
      title={t('home.actions.myWork')}
      hint={
        reviews > 0 ? (
          <span className="quick-hint-alert">{t('home.reviews.pending', { count: reviews })}</span>
        ) : (
          <span className="faint">{t('home.actions.myWorkHint')}</span>
        )
      }
      badge={reviews}
      onClick={openMyWork}
    />
  );

  return (
    <motion.header className={`home-header${compact ? ' compact' : ''}`} variants={rise}>
      <div className="home-hello">
        <h1>
          {t(greeting(now.getHours()))}
          {firstName ? (
            <>
              , <span className="home-name">{firstName}</span>
            </>
          ) : null}
        </h1>
        <p>{date.charAt(0).toUpperCase() + date.slice(1)}</p>
      </div>

      {compact && accounts.length > 0 && (
        <div className="quick-actions" style={{ '--actions': hasOrg ? 2 : 1 } as CSSProperties}>
          {myWorkAction}
          {hasOrg && prsAction}
        </div>
      )}
      {!compact && (
        <div className="quick-actions" style={{ '--actions': hasOrg ? 6 : 5 } as CSSProperties}>
          {myWorkAction}
          {hasOrg && prsAction}
          <QuickAction
            icon={<FolderOpen size={18} />}
            title={t('home.actions.open')}
            hint={<Kbd>{formatShortcut({ mod: true, key: 'O' }, t)}</Kbd>}
            onClick={() => void openRepoFolder()}
          />
          <QuickAction
            icon={<Download size={18} />}
            title={t('home.actions.clone')}
            hint={<Kbd>{formatShortcut({ mod: true, shift: true, key: 'O' }, t)}</Kbd>}
            onClick={() => open({ kind: 'clone' })}
          />
          <QuickAction
            icon={<FolderPlus size={18} />}
            title={t('home.actions.create')}
            hint={<span className="faint">{t('home.actions.newRepo')}</span>}
            onClick={() => open({ kind: 'init' })}
          />
          <QuickAction
            icon={<Users size={18} />}
            title={t('home.actions.accounts')}
            hint={
              accounts.length ? (
                <span className="avatar-stack">
                  {accounts.slice(0, 4).map((a) => (
                    <Avatar key={a.id} name={a.label || a.username} url={a.avatarUrl} size={18} />
                  ))}
                  <span className="faint">{accounts.length}</span>
                </span>
              ) : (
                <span className="faint">{t('home.actions.noAccount')}</span>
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
  badge = 0,
  onClick,
}: {
  icon: ReactNode;
  title: string;
  hint: ReactNode;
  /** Nombre affiché sur l'icône (relectures en attente…), rien à 0. */
  badge?: number;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      className="quick-action"
      onClick={onClick}
      title={typeof hint === 'string' ? `${title} — ${hint}` : title}
    >
      <span className="quick-icon">
        {icon}
        {badge > 0 && (
          <motion.span
            key={badge}
            className="quick-badge"
            initial={{ scale: 0.6 }}
            animate={{ scale: 1 }}
            transition={{ type: 'spring', stiffness: 500, damping: 18 }}
          >
            {badge > 99 ? '99+' : badge}
          </motion.span>
        )}
      </span>
      <span className="quick-text">
        <span className="quick-title">{title}</span>
        <span className="quick-hint">{hint}</span>
      </span>
    </button>
  );
}
