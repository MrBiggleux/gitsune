import { AnimatePresence, MotionConfig, motion } from 'motion/react';
import { Suspense, useEffect, useState } from 'react';
import { CommandPalette } from './components/CommandPalette';
import { HelpDialog } from './components/LazyViews';
import { DropOverlay } from './components/DropOverlay';
import { Splitter } from './components/Splitter';
import { ContextMenu } from './components/Menu';
import { QuickOpen } from './components/QuickOpen';
import { Dialogs } from './components/dialogs/Dialogs';
import { Home } from './components/home/Home';
import { RepoView } from './components/repo/RepoView';
import { TabStrip } from './components/TabStrip';
import { Toasts } from './components/Toasts';
import { useCloneLinks } from './hooks/useCloneLinks';
import { useShortcuts } from './hooks/useShortcuts';
import { useAnimations, useLite, useTheme } from './hooks/useTheme';
import { backend } from './lib/backend';
import { languageInfo } from './i18n';
import { useAccounts } from './store/accounts';
import { greetAfterUpdate, useHelp } from './store/help';
import { useRepos } from './store/repos';
import { useLayout } from './store/layout';
import { useSettings } from './store/settings';
import { useRepoSourcesSync } from './store/repoSources';
import { useSourcesSchedule } from './store/sources';
import { useTabs } from './store/tabs';
import { initMcpSync } from './store/mcp';
import { initRegistry } from './store/registry';
import { startReviewWatch } from './store/reviewWatch';
import { startUpdateChecks } from './store/updates';
import { useWorkspaces } from './store/workspaces';
import { initDisplay } from './store/display';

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
  const lite = useLite();
  const { tabs, activeId } = useTabs();
  const active = tabs.find((t) => t.id === activeId);
  const language = useSettings((s) => s.language);
  // Onglets sur le côté : panneau à gauche, redimensionnable sauf réduit aux initiales.
  const sideTabs = useSettings((s) => s.tabsPosition === 'side');
  const compactTabs = useLayout((s) => s.tabsCompact);
  // Aide : chargée à la première ouverture (`React.lazy`), puis gardée pour son animation
  // de fermeture. Astuce React : mettre à jour un état pendant le rendu pour « suivre » une
  // valeur, sans effet ni rendu intermédiaire.
  const helpOpen = useHelp((s) => s.open);
  const [helpUsed, setHelpUsed] = useState(helpOpen);
  if (helpOpen && !helpUsed) setHelpUsed(true);

  // Langue du document : lecteurs d'écran, césure, correcteur orthographique.
  useEffect(() => {
    document.documentElement.lang = languageInfo(language).locale;
  }, [language]);

  useEffect(() => {
    void useAccounts.getState().load();
    // Bureau à distance : affichage léger en mode automatique (voir store/display.ts).
    initDisplay();
    // Registre des dépôts (fichier du moteur) : rétabli s'il est plus récent, puis tenu à jour.
    void initRegistry();
    // Serveur MCP : son fichier de réglage suit l'interrupteur (et celui des fonctions IA).
    initMcpSync();
    // Espaces de travail : parcourus au lancement (accueil et palette de commandes).
    void useWorkspaces.getState().scan();
    // Surveillance des dossiers : le moteur signale chaque modification d'un dépôt ouvert.
    // Le moteur dit ce qui a changé : l'état seul après un enregistrement, les références
    // seules après un fetch (voir lib/repoChange.ts).
    return backend.onRepoChanged((change) => useRepos.getState().changed(change));
  }, []);

  // Après une mise à jour : les notes de version, une fois (voir store/onboarding.ts) ;
  // puis recherche des versions plus récentes (site Bestiaire, voir store/updates.ts).
  useEffect(() => {
    greetAfterUpdate();
    startUpdateChecks();
    // Relectures demandées : badge de « Mon travail » et notification (store/reviewWatch.ts).
    startReviewWatch();
  }, []);

  // Affichage léger : motion saute les animations de déplacement et d'échelle (seule
  // l'opacité reste, sur une durée courte), comme lorsque le système réduit les animations.
  return (
    <MotionConfig reducedMotion={lite ? 'always' : 'never'}>
      <div className={`app${sideTabs ? ' tabs-side' : ''}`}>
        <TabStrip />
        {sideTabs && !compactTabs && <Splitter panel="tabs" edge="end" />}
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
        {/* Après les dialogues : l'aide s'ouvre par-dessus (depuis les Réglages, par F1…). */}
        {helpUsed && (
          <Suspense fallback={null}>
            <HelpDialog />
          </Suspense>
        )}
        <CommandPalette />
        <QuickOpen />
        <ContextMenu />
        <DropOverlay />
        <Toasts />
      </div>
    </MotionConfig>
  );
}
