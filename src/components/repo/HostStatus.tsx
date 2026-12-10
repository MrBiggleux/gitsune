import { affectedServices, statusSourceOf } from '@bestiaire/connectors';
import { ChevronDown, CircleCheck, ExternalLink, RefreshCw } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { useEffect, useRef, useState, type RefObject } from 'react';
import { createPortal } from 'react-dom';
import { useT } from '../../i18n';
import { relativeTime } from '../../lib/format';
import { openLink } from '../../lib/openLink';
import type { HostHealth, RepoInfo, StatusSource } from '../../lib/types';
import {
  healthKey,
  loadHostStatus,
  SOURCE_NAMES,
  useHostStatus,
  useHostStatusPolling,
} from '../../store/hostStatus';
import { errorText } from '../../store/toasts';
import { openMenu } from '../Menu';
import { ProviderMark } from '../dialogs/common';
import { Spinner } from '../ui';
import { hostedRemotes, openOnHost, openOnHostItems, openOnHostLabel } from './openOnHost';

/** Étapes publiées connues (traduites) ; les autres s'affichent telles quelles. */
const STAGES = ['investigating', 'identified', 'monitoring', 'in_progress', 'scheduled'] as const;

/**
 * Bouton de l'hébergeur (à droite de la barre d'outils) : ouvre le dépôt chez l'hébergeur,
 * et porte une pastille de couleur selon l'état public de celui-ci (verte : tout va bien) (GitHub, Bitbucket,
 * Azure DevOps, GitLab.com). La flèche ouvre le détail : services touchés, incidents en
 * cours, lien vers la page de statut. Serveur auto-hébergé : le bouton seul.
 */
export function HostButton({ info }: { info: RepoInfo }) {
  const t = useT();
  const hosted = hostedRemotes(info);
  const remote = hosted[0];
  const source = remote ? statusSourceOf(remote.hosted.host) : null;
  useHostStatusPolling(source);
  // Astuce React : sélecteur étroit, la barre ne se redessine que si cet état change.
  const status = useHostStatus((s) => (source ? s.entries[source]?.data : null));
  // Ouvert : position du panneau, calculée au clic d'après le bouton (pas dans un effet).
  const [place, setPlace] = useState<Place | null>(null);
  const anchor = useRef<HTMLDivElement>(null);
  if (!remote) return null;
  const health = status?.health ?? null;
  const stateLine = status
    ? `\n${SOURCE_NAMES[status.source]} : ${status.summary ?? t(`hostStatus.health.${healthKey(status.health)}`)}`
    : '';
  return (
    <div className="icon-split host-split" ref={anchor}>
      <button
        type="button"
        className="icon-btn host-btn"
        title={`${openOnHostLabel(remote, false, t)}${hosted.length > 1 ? `\n${t('repo.toolbar.openOnHostOthers')}` : ''}${stateLine}`}
        onClick={() => openOnHost(remote)}
        onContextMenu={hosted.length > 1 ? (e) => openMenu(e, openOnHostItems(info, t)) : undefined}
      >
        <ProviderMark provider={remote.hosted.provider} size={17} title={null} />
        {/* Pastille verte quand tout va bien, colorée (et pulsante) en cas d'incident. */}
        {health && <span key={health} className={`host-dot health-${health}`} aria-hidden />}
      </button>
      {source && (
        <button
          type="button"
          className="icon-btn icon-split-more"
          aria-label={t('hostStatus.open', { host: SOURCE_NAMES[source] })}
          aria-expanded={!!place}
          title={t('hostStatus.open', { host: SOURCE_NAMES[source] })}
          onClick={() => {
            const rect = anchor.current?.getBoundingClientRect();
            setPlace((p) =>
              p || !rect
                ? null
                : { top: rect.bottom + 6, right: Math.max(8, window.innerWidth - rect.right) },
            );
          }}
        >
          <ChevronDown size={12} />
        </button>
      )}
      {source && (
        <HostStatusPanel
          source={source}
          anchor={anchor}
          place={place}
          onClose={() => setPlace(null)}
        />
      )}
    </div>
  );
}

/** Position du panneau (coin haut droit, sous le bouton). */
interface Place {
  top: number;
  right: number;
}

/** Couleur d'une santé (pastille). */
function HealthDot({ health }: { health: HostHealth }) {
  return <span className={`health-dot health-${health}`} aria-hidden />;
}

/**
 * Détail de l'état d'un hébergeur, sous son bouton : santé, incidents en cours (étape,
 * dernière mise à jour), services touchés. Fermé par un clic ailleurs ou Échap.
 */
function HostStatusPanel({
  source,
  anchor,
  place,
  onClose,
}: {
  source: StatusSource;
  anchor: RefObject<HTMLDivElement | null>;
  place: Place | null;
  onClose: () => void;
}) {
  const t = useT();
  const entry = useHostStatus((s) => s.entries[source]);
  const panel = useRef<HTMLDivElement>(null);
  const open = !!place;

  useEffect(() => {
    if (!open) return;
    // Ouvert : relu s'il date de plus de 5 minutes.
    void loadHostStatus(source);
    const onDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (!panel.current?.contains(target) && !anchor.current?.contains(target)) onClose();
    };
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    document.addEventListener('mousedown', onDown);
    window.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      window.removeEventListener('keydown', onKey);
    };
  }, [open, anchor, source, onClose]);

  const status = entry?.data ?? null;
  const affected = status ? affectedServices(status.services) : [];
  const name = SOURCE_NAMES[source];
  const stage = (s: string) =>
    (STAGES as readonly string[]).includes(s)
      ? t(`hostStatus.stages.${s as (typeof STAGES)[number]}`)
      : s;

  return createPortal(
    <AnimatePresence>
      {place && (
        <motion.div
          ref={panel}
          className="host-status-panel"
          role="dialog"
          aria-label={t('hostStatus.title', { host: name })}
          style={{ top: place.top, right: place.right }}
          initial={{ opacity: 0, y: -6, scale: 0.98 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={{ opacity: 0, y: -4, scale: 0.98 }}
          transition={{ duration: 0.14, ease: [0.2, 0.8, 0.2, 1] }}
        >
          <header className="host-status-head">
            {status ? <HealthDot health={status.health} /> : <span className="health-dot" />}
            <div className="host-status-title">
              <strong>{t('hostStatus.title', { host: name })}</strong>
              <span className="faint">
                {status
                  ? (status.summary ?? t(`hostStatus.health.${healthKey(status.health)}`))
                  : entry?.error
                    ? t('hostStatus.unavailable')
                    : t('hostStatus.loading')}
              </span>
            </div>
            <button
              type="button"
              className="icon-btn small"
              title={t('hostStatus.refresh')}
              disabled={entry?.loading}
              onClick={() => void loadHostStatus(source, true)}
            >
              <RefreshCw size={13} className={entry?.loading ? 'spinning' : undefined} />
            </button>
          </header>

          {!status && entry?.loading && (
            <div className="host-status-empty">
              <Spinner />
            </div>
          )}
          {entry?.error != null && (
            <p className="host-status-error faint">{errorText(entry.error)}</p>
          )}

          {status && status.incidents.length > 0 && (
            <section>
              <h4>{t('hostStatus.incidents')}</h4>
              {status.incidents.map((incident) => (
                <button
                  key={incident.name}
                  type="button"
                  className="host-incident"
                  disabled={!incident.url}
                  onClick={() => incident.url && void openLink(incident.url)}
                >
                  <HealthDot health={incident.impact} />
                  <span className="host-incident-text">
                    <span className="host-incident-name">{incident.name}</span>
                    <span className="faint">
                      {stage(incident.stage)}
                      {incident.updatedAt ? ` · ${relativeTime(incident.updatedAt)}` : ''}
                    </span>
                    {incident.update && (
                      <span className="host-incident-update">{incident.update}</span>
                    )}
                  </span>
                </button>
              ))}
            </section>
          )}

          {status && affected.length > 0 && (
            <section>
              <h4>{t('hostStatus.services')}</h4>
              <ul className="host-services">
                {affected.map((s) => (
                  <li key={s.name}>
                    <HealthDot health={s.health} />
                    <span className="grow">
                      {s.name}
                      {s.regions.length > 0 && (
                        <span className="faint"> ({s.regions.join(', ')})</span>
                      )}
                    </span>
                    <span className={`host-health health-${s.health}`}>
                      {t(`hostStatus.health.${healthKey(s.health)}`)}
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          )}

          {status && affected.length === 0 && status.incidents.length === 0 && (
            <p className="host-status-ok">
              <CircleCheck size={15} /> {t('hostStatus.allGood')}
            </p>
          )}

          <footer className="host-status-foot">
            {entry?.at ? (
              <span className="faint">
                {t('hostStatus.checked', { when: relativeTime(entry.at / 1000) })}
              </span>
            ) : (
              <span />
            )}
            <button
              type="button"
              className="link-btn"
              onClick={() => void openLink(status?.pageUrl ?? pageOf(source))}
            >
              <ExternalLink size={12} /> {t('hostStatus.page')}
            </button>
          </footer>
        </motion.div>
      )}
    </AnimatePresence>,
    document.body,
  );
}

const pageOf = (source: StatusSource) =>
  ({
    github: 'https://www.githubstatus.com',
    bitbucket: 'https://bitbucket.status.atlassian.com',
    'azure-devops': 'https://status.dev.azure.com',
    gitlab: 'https://status.gitlab.com',
  })[source];
