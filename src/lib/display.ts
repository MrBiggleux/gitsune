/**
 * Rendu de l'interface : matériel (GPU) ou logiciel (processeur). Sans GPU (machine
 * virtuelle, Windows Server, bureau à distance), WebView2 et Chromium dessinent tout au
 * processeur : flous, grandes ombres et animations y deviennent coûteux. Gitsune passe alors
 * en affichage léger (réglage « automatique », voir hooks/useTheme.ts et store/display.ts).
 */

/**
 * Moteurs de rendu logiciels reconnus dans le nom donné par WebGL : SwiftShader (Chromium,
 * WebView2 sans GPU), pilote de rendu de base de Microsoft (Windows sans pilote graphique,
 * machines virtuelles), llvmpipe et softpipe (Mesa, Linux).
 */
const SOFTWARE = /swiftshader|basic render driver|llvmpipe|softpipe|software rasterizer/i;

/** Le nom du moteur de rendu WebGL désigne un rendu au processeur. */
export function isSoftwareRenderer(renderer: string): boolean {
  return SOFTWARE.test(renderer);
}

/**
 * Sonde le rendu une fois, au démarrage : un contexte WebGL refusé avec
 * `failIfMajorPerformanceCaveat` (le navigateur ne propose qu'un rendu logiciel), ou un
 * moteur logiciel reconnu. Le contexte est libéré aussitôt.
 */
export function detectSoftwareRendering(): boolean {
  if (typeof document === 'undefined') return false;
  try {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl', { failIfMajorPerformanceCaveat: true });
    if (!gl) {
      // Sans WebGL du tout (désactivé, pilote sur liste noire) : rendu logiciel probable ;
      // avec WebGL mais seulement en mode dégradé : rendu logiciel certain.
      return true;
    }
    const info = gl.getExtension('WEBGL_debug_renderer_info');
    const renderer = String(
      gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER) ?? '',
    );
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return isSoftwareRenderer(renderer);
  } catch {
    return false;
  }
}
