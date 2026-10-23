/**
 * Lien d'une adresse de courriel (auteur, committer) : `mailto:`, sauf pour une adresse
 * « noreply » de GitHub (`12345+login@users.noreply.github.com`), qui ne reçoit rien : on
 * ouvre alors le profil de `login` (github.com ou GitHub Enterprise Server).
 */
export type EmailLink =
  { kind: 'mail'; href: string } | { kind: 'profile'; href: string; login: string; host: string };

const NOREPLY = /^(?:\d+\+)?([a-z\d](?:[a-z\d-]*[a-z\d])?)@users\.noreply\.([a-z\d.-]+)$/i;
const EMAIL = /^[^\s@<>()"]+@[^\s@<>()"]+\.[^\s@<>()"]+$/;

export function emailLink(email: string): EmailLink | null {
  const value = email.trim();
  const noreply = NOREPLY.exec(value);
  if (noreply) {
    const [, login, host] = noreply;
    return { kind: 'profile', href: `https://${host}/${login}`, login, host };
  }
  return EMAIL.test(value) ? { kind: 'mail', href: `mailto:${encodeURI(value)}` } : null;
}
