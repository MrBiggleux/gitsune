/**
 * Réglages d'exemple du mode démo (navigateur, sans Tauri) : une règle de liens « Jira »
 * fictive, pour montrer les références cliquables et la colonne « Issues » du graphe. Posée
 * une seule fois : supprimée dans les réglages, elle ne revient pas.
 */
import { useSettings } from '../store/settings';

const SEEDED = 'gitsune.demo.trackers';

export function seedDemoSettings() {
  if (typeof window === 'undefined' || '__TAURI_INTERNALS__' in window) return;
  try {
    if (localStorage.getItem(SEEDED)) return;
    localStorage.setItem(SEEDED, '1');
  } catch {
    return;
  }
  const { issueTrackers, set } = useSettings.getState();
  if (issueTrackers.some((r) => r.id === 'demo-jira')) return;
  set({
    issueTrackers: [
      ...issueTrackers,
      {
        id: 'demo-jira',
        name: 'Jira',
        pattern: '\\b(GSN-\\d+)\\b',
        url: 'https://jira.example.com/browse/$1',
        enabled: true,
        scope: '',
      },
    ],
  });
}
