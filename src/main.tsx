import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { preloadLazyViews } from './lib/lazyViews';
import './styles/themes.css';
import './styles/app.css';
import './styles/repo.css';
import './styles/home.css';
import './styles/dialogs.css';
import './styles/code.css';
import './styles/stats.css';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);

// Vues chargées à la demande : préchargées une fois l'interface affichée.
preloadLazyViews();
