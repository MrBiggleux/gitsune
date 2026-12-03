import { t } from '../i18n';
import { repoName, sortRecent, useRecent, type RecentRepo } from '../store/recent';
import { useSettings } from '../store/settings';
import { useWorkspaces, type Workspace } from '../store/workspaces';
import { appLog, errorForLog } from './appLog';
import { backend } from './backend';
import { gitsuneLink, type GitsuneCommand } from './gitsuneLinks';
import type { JumpList, JumpListItem } from './types';

/**
 * Jump List de Windows (clic droit sur l'icône de Gitsune dans la barre des tâches) et menu
 * du Dock de macOS (même contenu, tant que Gitsune tourne) : dépôts épinglés et récents,
 * espaces de travail, et quelques tâches. Chaque entrée est un lien
 * `gitsune://` (`open`, `workspace`, `command`) que Gitsune reçoit comme ceux des autres
 * applications de la suite (`useCloneLinks`). Le moteur (`jumplist.rs`) vérifie les liens,
 * répartit les places (Windows : 10 par défaut, réglage du système ; Dock : 15) et, sous
 * Windows, écarte les entrées que l'utilisateur a retirées de la liste.
 */

/** Entrées envoyées au plus par catégorie (le moteur garde celles qui tiennent). */
const MAX_PER_CATEGORY = 10;
/** Délai avant d'écrire la liste : plusieurs ouvertures d'affilée ne l'écrivent qu'une fois. */
const DELAY = 1500;

/** Tâches, dans l'ordre d'affichage. */
const TASKS: { command: GitsuneCommand; label: () => string }[] = [
  { command: 'open-folder', label: () => t('dialogs.palette.open') },
  { command: 'clone', label: () => t('dialogs.palette.clone') },
  { command: 'init', label: () => t('dialogs.palette.init') },
  { command: 'my-work', label: () => t('home.actions.myWork') },
];

const repoItem = (repo: RecentRepo): JumpListItem => ({
  title: repo.name || repoName(repo.path),
  link: gitsuneLink('open', { repo: repo.path }),
  description: repo.path,
});

/** Liste à afficher, d'après les dépôts récents et les espaces de travail. */
export function buildJumpList(recent: RecentRepo[], workspaces: Workspace[]): JumpList {
  const sorted = sortRecent(recent);
  const pinned = sorted.filter((r) => r.pinned);
  const others = sorted.filter((r) => !r.pinned);
  const categories = [
    { title: t('home.recent.pinned'), items: pinned.map(repoItem) },
    { title: t('home.recent.others'), items: others.map(repoItem) },
    {
      title: t('workspaces.title'),
      items: workspaces.map((w) => ({
        title: repoName(w.path),
        link: gitsuneLink('workspace', { path: w.path }),
        description: w.path,
      })),
    },
  ];
  return {
    categories: categories
      .map((c) => ({ ...c, items: c.items.slice(0, MAX_PER_CATEGORY) }))
      .filter((c) => c.items.length > 0),
    tasks: TASKS.map(({ command, label }) => ({
      title: label(),
      link: gitsuneLink('command', { id: command }),
      description: '',
    })),
  };
}

/**
 * Tient la Jump List à jour : récents, espaces de travail et langue suivis, écriture
 * différée et seulement si la liste a changé. Renvoie la fonction qui arrête le suivi.
 *
 * Astuce React : ce suivi s'abonne aux stores zustand hors de tout composant
 * (`store.subscribe`) ; il ne provoque aucun rendu et ne dépend pas de l'écran affiché.
 */
export function startJumpList(): () => void {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let sent = '';
  const write = () => {
    timer = undefined;
    const list = buildJumpList(useRecent.getState().repos, useWorkspaces.getState().workspaces);
    const json = JSON.stringify(list);
    if (json === sent) return;
    sent = json;
    backend.setJumpList(list).catch((error) => {
      // Réessayée au prochain changement.
      sent = '';
      appLog.warn(`Jump List : ${errorForLog(error)}`);
    });
  };
  const schedule = () => {
    clearTimeout(timer);
    timer = setTimeout(write, DELAY);
  };
  schedule();
  const stops = [
    useRecent.subscribe((s, p) => s.repos !== p.repos && schedule()),
    // Les parcours et résumés changent souvent ce store : seule la liste des espaces compte.
    useWorkspaces.subscribe((s, p) => s.workspaces !== p.workspaces && schedule()),
    useSettings.subscribe((s, p) => s.language !== p.language && schedule()),
  ];
  return () => {
    clearTimeout(timer);
    for (const stop of stops) stop();
  };
}
