import { describe, expect, it } from 'vitest';
import { MAX_SVG_BYTES, svgDataUrl } from './svgIcon';

describe('icône SVG d’un dépôt', () => {
  it('data URL d’un SVG, UTF-8 compris', () => {
    const url = svgDataUrl('  <svg viewBox="0 0 1 1"><title>Été</title></svg>\n');
    expect(url?.startsWith('data:image/svg+xml;base64,')).toBe(true);
    const decoded = new TextDecoder().decode(
      Uint8Array.from(atob(url!.split(',')[1]), (c) => c.charCodeAt(0)),
    );
    expect(decoded).toBe('<svg viewBox="0 0 1 1"><title>Été</title></svg>');
  });

  it('refuse ce qui n’est pas un SVG, ou trop gros', () => {
    expect(svgDataUrl('')).toBeNull();
    expect(svgDataUrl('<html><body/></html>')).toBeNull();
    expect(svgDataUrl(`<svg>${'x'.repeat(MAX_SVG_BYTES)}</svg>`)).toBeNull();
  });
});
