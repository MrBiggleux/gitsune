import { AnimatePresence, motion } from 'motion/react';
import { useEffect } from 'react';
import { CommandPalette } from './components/CommandPalette';
import { ContextMenu } from './components/Menu';
import { QuickOpen } from './components/QuickOpen';
import { Dialogs } from './components/dialogs/Dialogs';
import { Home } from './components/home/Home';
import { RepoView } from './components/repo/RepoView';
import { TabStrip } from './components/TabStrip';
import { Toasts } from './components/Toasts';
import { useCloneLinks } from './hooks/useCloneLinks';
import { useShortcuts } from './hooks/useShortcuts';
import { useAnimations, useTheme } from './hooks/useTheme';
import { backend } from './lib/backend';
import { languageInfo } from './i18n';
import { useAccounts } from './store/accounts';
import { useRepos } from './store/repos';
import { useSettings } from './store/settings';
import { useRepoSourcesSync } from './store/repoSources';
import { useSourcesSchedule } from './store/sources';
import { useTabs } from './store/tabs';
import { useWorkspaces } from './store/workspaces';

export function App() {
  useTheme();
  useShortcuts();
  // Liens « Ouvrir avec… » des hébergeurs : dialogue de clone prérempli.
  useCloneLinks();
  // Sources partagées : vérifiées peu après le démarrage, puis régulièrement.
  useSourcesSchedule();
  // … et les dépôts qui en utilisent des éléments, réévalués à chaque mise à jour.
  useRepoSourcesSync();
  const animations = useAnimations();
  const { tabs, activeId } = useTabs();
  const active = tabs.find((t) => t.id === activeId);
  const language = useSettings((s) => s.language);

  // Langue du document : lecteurs d'écran, césure, correcteur orthographique.
  useEffect(() => {
    document.documentElement.lang = languageInfo(language).locale;
  }, [language]);

  useEffect(() => {
    void useAccounts.getState().load();
    // Espaces de travail : parcourus au lancement (accueil et palette de commandes).
    void useWorkspaces.getState().scan();
    // Surveillance des dossiers : le moteur signale chaque modification d'un dépôt ouvert.
    return backend.onRepoChanged((path) => void useRepos.getState().refresh(path));
  }, []);

  return (
    <div className="app">
      <TabStrip />
      <main className="app-main">
        <AnimatePresence mode="popLayout" initial={false}>
          <motion.div
            key={active?.path ?? 'home'}
            className="page"
            initial={animations ? { opacity: 0, y: 6 } : false}
            animate={{ opacity: 1, y: 0 }}
            exit={animations ? { opacity: 0 } : undefined}
            transition={{ duration: 0.16, ease: [0.2, 0.8, 0.2, 1] }}
          >
            {active ? <RepoView path={active.path} /> : <Home />}
          </motion.div>
        </AnimatePresence>
      </main>
      <Dialogs />
      <CommandPalette />
      <QuickOpen />
      <ContextMenu />
      <Toasts />
    </div>
  );
}
