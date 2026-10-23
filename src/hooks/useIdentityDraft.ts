import { useState } from 'react';
import type { Identity } from '../lib/types';
import { EMPTY_IDENTITY, validEmail } from '../store/identity';

const same = (a: Identity | null, b: Identity | null) =>
  (a?.name ?? '') === (b?.name ?? '') && (a?.email ?? '') === (b?.email ?? '');

/**
 * Brouillon d'une identité : suit la valeur enregistrée tant qu'on ne la modifie pas.
 * Astuce React : plutôt qu'un effet qui recopie la valeur chargée dans l'état (deux rendus,
 * et un risque d'écraser la saisie), on garde `null` tant que rien n'est saisi et on
 * affiche la valeur enregistrée à la place.
 */
export function useIdentityDraft(saved: Identity | null) {
  const [draft, setDraft] = useState<Identity | null>(null);
  const value = draft ?? saved ?? EMPTY_IDENTITY;
  const dirty = draft !== null && !same(draft, saved);
  const valid = validEmail(value.email);
  return { value, setDraft, dirty, valid, reset: () => setDraft(null) };
}
