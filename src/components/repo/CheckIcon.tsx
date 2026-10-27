import { Check, CircleDashed, CircleDot, X } from 'lucide-react';
import type { CheckState } from '../../lib/types';

/**
 * État des vérifications (CI) d'une pull request. Module à part : le panneau des PR de
 * l'organisation s'en sert sans tirer toute la vue des pull requests du dépôt (chargée à
 * la demande).
 */
export const CheckIcon = ({ state, size = 14 }: { state: CheckState; size?: number }) =>
  state === 'success' ? (
    <Check size={size} className="tone-ok" strokeWidth={3} />
  ) : state === 'failure' ? (
    <X size={size} className="tone-error" strokeWidth={3} />
  ) : state === 'pending' ? (
    <CircleDot size={size} className="tone-warn pulse" />
  ) : (
    <CircleDashed size={size} className="faint" />
  );
