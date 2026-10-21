/**
 * Prism avec les langages courants. Les grammaires de `prismjs/components` s'enregistrent
 * sur la variable globale `Prism` : on la pose avant de les importer (l'ordre des imports
 * compte : un module importé est exécuté avant les suivants).
 */
import Prism from 'prismjs';

(globalThis as { Prism?: typeof Prism }).Prism ??= Prism;

export default Prism;
