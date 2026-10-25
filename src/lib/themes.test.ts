import { describe, expect, it } from 'vitest';
import css from '../styles/themes.css?raw';
import { HIGH_CONTRAST_THEMES, isHighContrast, THEMES, themeFor } from './themes';

/** Variables `#rrggbb` d'une palette de themes.css. */
function palette(id: string): Record<string, string> {
  const block = new RegExp(`\\[data-palette='${id}'\\] \\{([^}]*)\\}`).exec(css)?.[1] ?? '';
  return Object.fromEntries(
    [...block.matchAll(/--([\w-]+):\s*(#[0-9a-f]{6})/gi)].map((m) => [m[1], m[2]]),
  );
}

/** Rapport de contraste WCAG entre deux couleurs. */
function contrast(a: string, b: string) {
  const luminance = (hex: string) => {
    const [r, g, b] = [1, 3, 5].map((i) => {
      const c = parseInt(hex.slice(i, i + 2), 16) / 255;
      return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

describe('thèmes', () => {
  it('chaque thème a sa palette dans themes.css', () => {
    for (const theme of THEMES) expect(css).toContain(`[data-palette='${theme.id}']`);
  });

  it('couleurs forcées (Windows) : couleurs système, sans laisser le navigateur les imposer', () => {
    const forced = /:root\[data-forced='on'\] \{([^}]*)\}/.exec(css)?.[1] ?? '';
    expect(forced).toContain('forced-color-adjust: none');
    for (const name of ['--bg: Canvas', '--text: CanvasText', '--accent: Highlight'])
      expect(forced).toContain(name);
  });

  it('un thème à contraste élevé par famille', () => {
    expect(isHighContrast(HIGH_CONTRAST_THEMES.dark)).toBe(true);
    expect(isHighContrast(HIGH_CONTRAST_THEMES.light)).toBe(true);
    expect(themeFor('light', HIGH_CONTRAST_THEMES.dark)).toBe('gitsune-light');
  });

  it.each(Object.values(HIGH_CONTRAST_THEMES))('%s : contrastes WCAG', (id) => {
    const v = palette(id);
    for (const bg of ['bg', 'bg-elev', 'bg-elev-2', 'bg-hover']) {
      for (const text of ['text', 'text-muted', 'text-faint'])
        expect(contrast(v[text], v[bg]), `${text} / ${bg}`).toBeGreaterThanOrEqual(7);
      for (const [name, color] of Object.entries(v)) {
        if (/^(syn-|error$|warn$|info$|ok$|accent$)/.test(name))
          expect(contrast(color, v[bg]), `${name} / ${bg}`).toBeGreaterThanOrEqual(4.5);
        if (/^(lane-|border)/.test(name))
          expect(contrast(color, v[bg]), `${name} / ${bg}`).toBeGreaterThanOrEqual(3);
      }
    }
    expect(contrast(v['accent'], v['on-accent'])).toBeGreaterThanOrEqual(7);
    expect(contrast(v['error'], v['on-error'])).toBeGreaterThanOrEqual(7);
  });
});
