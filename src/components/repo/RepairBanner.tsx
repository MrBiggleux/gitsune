import { ChevronDown, Wrench } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { useEffect, useState } from 'react';
import { useT } from '../../i18n';
import { useRepair } from '../../store/repair';

/**
 * Bandeau des références cassées (objets absents de la copie) : vérifiées à l'ouverture du
 * dépôt, réparées en un clic (branches distantes retirées puis fetch ; une branche locale
 * ou un tag cassé n'a plus de contenu à perdre).
 */
export function RepairBanner({ path }: { path: string }) {
  const t = useT();
  const broken = useRepair((s) => s.broken[path]);
  const dismissed = useRepair((s) => !!s.dismissed[path]);
  const [details, setDetails] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    void useRepair.getState().check(path);
  }, [path]);

  const show = !!broken?.length && !dismissed;
  const fixable = broken?.filter((b) => !b.current).length ?? 0;

  return (
    <AnimatePresence initial={false}>
      {show && (
        <motion.div
          className="op-banner repair-banner"
          role="alert"
          initial={{ height: 0, opacity: 0 }}
          animate={{ height: 'auto', opacity: 1 }}
          exit={{ height: 0, opacity: 0 }}
        >
          <div className="repair-banner-row">
            <Wrench size={15} />
            <span className="grow">
              <strong>{t('repo.repair.title', { count: broken.length })}</strong>{' '}
              <span className="faint">{t('repo.repair.body')}</span>
            </span>
            <button
              type="button"
              className="btn small ghost"
              aria-expanded={details}
              onClick={() => setDetails(!details)}
            >
              {t('repo.repair.details')}{' '}
              <ChevronDown size={13} className={details ? 'rotated' : undefined} />
            </button>
            {fixable > 0 && (
              <button
                type="button"
                className="btn small primary"
                disabled={busy}
                onClick={async () => {
                  setBusy(true);
                  await useRepair.getState().repair(path);
                  setBusy(false);
                }}
              >
                {t('repo.repair.fix')}
              </button>
            )}
            <button
              type="button"
              className="btn small ghost"
              onClick={() => useRepair.getState().dismiss(path)}
            >
              {t('repo.repair.ignore')}
            </button>
          </div>
          {details && (
            <ul className="repair-list mono">
              {broken.map((b) => (
                <li key={b.name} title={b.target}>
                  {b.name.replace(/^refs\/(heads|remotes|tags)\//, '')}
                  <span className="faint">
                    {' '}
                    · {t(`repo.repair.kind.${b.kind}`)} · {b.target.slice(0, 10)}
                    {b.current && ` · ${t('repo.repair.current')}`}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </motion.div>
      )}
    </AnimatePresence>
  );
}
