import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { installErrorLogging } from './lib/appLog';
import { seedDemoSettings } from './lib/demoSettings';
import { preloadLazyViews } from './lib/lazyViews';
import './styles/themes.css';
import './styles/app.css';
import './styles/repo.css';
import './styles/home.css';
import './styles/dialogs.css';
import './styles/code.css';
import './styles/stats.css';
import './styles/review.css';
import './styles/help.css';

// Erreurs non rattrapées : journal de l'application et centre de notifications.
installErrorLogging();

// Mode démo (navigateur) : règle de liens d'exemple, avant le premier rendu.
seedDemoSettings();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);

// Vues chargées à la demande : préchargées une fois l'interface affichée.
preloadLazyViews();
