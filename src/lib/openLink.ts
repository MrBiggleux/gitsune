/**
 * Ouverture d'un lien dans le navigateur, avec un message en cas d'échec : adresse vide ou
 * d'un schéma refusé, ou ouverture impossible (permission, pas de navigateur…). Sans cela,
 * un clic sur un lien cassé ne produirait rien du tout.
 */
import { t } from '../i18n';
import { notify } from '../store/toasts';
import { backend } from './backend';

/** Adresse qu'on accepte d'ouvrir : web ou courriel. */
export const isOpenableUrl = (url: string | null | undefined): url is string =>
  !!url && /^(https?:\/\/[^\s/]+|mailto:\S)/i.test(url.trim());

export async function openLink(url: string | null | undefined): Promise<void> {
  const href = url?.trim() ?? '';
  if (!isOpenableUrl(href)) {
    notify.error(t('common.badLink', { url: href || '—' }));
    return;
  }
  try {
    await backend.openUrl(href);
  } catch (error) {
    notify.error(t('common.openLinkFailed', { url: href }), error);
  }
}
