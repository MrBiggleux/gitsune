/** Taille maximale d'un SVG d'icône (gardé, en data URL, dans le registre des dépôts). */
export const MAX_SVG_BYTES = 32 * 1024;

/**
 * SVG du dépôt en data URL (`data:image/svg+xml;base64,…`), à afficher dans une `<img>` :
 * un SVG chargé ainsi n'exécute aucun script ni ne charge de ressource externe. `null` :
 * pas un SVG, ou trop gros.
 */
export function svgDataUrl(svg: string): string | null {
  const text = svg.trim();
  if (!/<svg[\s>]/i.test(text)) return null;
  const bytes = new TextEncoder().encode(text);
  if (bytes.length > MAX_SVG_BYTES) return null;
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return `data:image/svg+xml;base64,${btoa(binary)}`;
}
