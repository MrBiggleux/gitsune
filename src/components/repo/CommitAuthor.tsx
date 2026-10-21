import { TriangleAlert } from 'lucide-react';
import { useEffect } from 'react';
import { useT } from '../../i18n';
import { hasOverride, isComplete, useIdentity } from '../../store/identity';
import { useUi } from '../../store/ui';
import { Avatar } from '../ui';

/**
 * Auteur des prochains commits, au-dessus du message : clic pour changer l'identité de ce
 * dépôt. Sans identité, un avertissement discret (le commit échouerait).
 */
export function CommitAuthor({ path }: { path: string }) {
  const t = useT();
  const data = useIdentity((s) => s.repos[path]);

  useEffect(() => {
    void useIdentity.getState().load(path);
  }, [path]);

  if (!data) return null;
  const openSettings = () =>
    useUi.getState().open({ kind: 'repo-settings', path, section: 'identity' });

  if (!isComplete(data.effective)) {
    return (
      <button type="button" className="commit-author missing" onClick={openSettings}>
        <TriangleAlert size={13} />
        <span className="ellipsis">{t('identity.missingShort')}</span>
      </button>
    );
  }

  const { name, email } = data.effective;
  return (
    <button
      type="button"
      className="commit-author"
      title={t('identity.change')}
      onClick={openSettings}
    >
      <Avatar name={name!} email={email!} size={16} />
      <span className="faint">{t('identity.commitAs')}</span>
      <span className="commit-author-name ellipsis">{name}</span>
      <span className="commit-author-email ellipsis">{email}</span>
      {hasOverride(data.local) && (
        <span className="badge accent">{t('identity.source.local')}</span>
      )}
    </button>
  );
}
