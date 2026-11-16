import { Boxes } from 'lucide-react';
import { useState } from 'react';
import { useT } from '../../i18n';
import { backend } from '../../lib/backend';
import { remoteTarget, useAccounts } from '../../store/accounts';
import { useRepos } from '../../store/repos';
import { useSubmodules } from '../../store/submodules';
import { withProgress } from '../../store/toasts';
import { Field, Modal } from '../ui';
import { AccountPicker } from './AccountPicker';
import type { DialogProps } from './Dialogs';

/** Chemin proposé d'après l'URL (`…/theme-kit.git` → `theme-kit`). */
const pathFromUrl = (url: string) =>
  url
    .trim()
    .replace(/[/\\]+$/, '')
    .split(/[/\\:]/)
    .pop()
    ?.replace(/\.git$/, '') ?? '';

/** Ajout d'un sous-module : URL, chemin dans le dépôt (déduit de l'URL), branche suivie. */
export function SubmoduleDialog({ dialog, open, onClose }: DialogProps<'submodule'>) {
  const t = useT();
  const [url, setUrl] = useState('');
  // `null` : chemin déduit de l'URL tant que l'utilisateur ne l'a pas modifié.
  const [subPath, setSubPath] = useState<string | null>(null);
  const [branch, setBranch] = useState('');
  // Compte pour cloner le sous-module ('' : automatique, d'après son hôte) ; retenu pour
  // ses updates à venir.
  const [accountId, setAccountId] = useState('');
  const path = subPath ?? pathFromUrl(url);
  const valid = !!url.trim() && !!path.trim();
  const target = remoteTarget(url, null);

  const submit = async () => {
    if (!valid) return;
    onClose();
    const repo = dialog.path;
    const name = path.trim();
    if (accountId) useAccounts.getState().setSubmoduleAccount(repo, name, accountId);
    await withProgress(t('submodules.adding', { name }), t('submodules.added', { name }), (opId) =>
      backend.submoduleAdd(
        repo,
        url.trim(),
        name,
        branch.trim() || null,
        accountId || undefined,
        opId,
      ),
    );
    await useSubmodules.getState().load(repo);
    void useRepos.getState().refresh(repo);
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={t('submodules.dialog.title')}
      icon={<Boxes size={18} />}
      width={480}
      footer={
        <>
          <button type="button" className="btn ghost" onClick={onClose}>
            {t('common.cancel')}
          </button>
          <button
            type="button"
            className="btn primary"
            disabled={!valid}
            onClick={() => void submit()}
          >
            {t('submodules.dialog.submit')}
          </button>
        </>
      }
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
      >
        <Field label={t('submodules.dialog.url')}>
          <input
            autoFocus
            className="input mono"
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            spellCheck={false}
            placeholder={t('submodules.dialog.urlPlaceholder')}
          />
        </Field>
        <Field label={t('submodules.dialog.path')} help={t('submodules.dialog.pathHelp')}>
          <input
            className="input mono"
            value={path}
            onChange={(e) => setSubPath(e.target.value)}
            spellCheck={false}
            placeholder="vendor/lib"
          />
        </Field>
        {target.host && (
          <Field label={t('submodules.dialog.account')} help={t('submodules.dialog.accountHelp')}>
            <AccountPicker target={target} value={accountId} onChange={setAccountId} />
          </Field>
        )}
        <Field label={t('submodules.dialog.branch')} help={t('submodules.dialog.branchHelp')}>
          <input
            className="input mono"
            value={branch}
            onChange={(e) => setBranch(e.target.value)}
            spellCheck={false}
            placeholder="main"
          />
        </Field>
        {/* Entrée valide le formulaire. */}
        <button type="submit" hidden />
      </form>
    </Modal>
  );
}
