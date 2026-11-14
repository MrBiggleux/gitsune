import { BookPlus, Check, EyeOff, Languages, SpellCheck } from 'lucide-react';
import { memo, useLayoutEffect, useMemo, useRef, type ReactNode } from 'react';
import { t, useT } from '../i18n';
import {
  addToDictionary,
  spellChecker,
  useMisspellings,
  useSpellIgnored,
  type SpellToken,
} from '../lib/spell';
import { SPELL_LANGUAGES, spellLanguageInfo, type SpellLanguage } from '../lib/spell/languages';
import { useSettings } from '../store/settings';
import { openMenu, openMenuBelow, type MenuItem } from './Menu';

/** Propriétés de mise en forme recopiées du champ vers son calque de soulignement. */
const MIRRORED = [
  'fontFamily',
  'fontSize',
  'fontWeight',
  'fontStyle',
  'letterSpacing',
  'wordSpacing',
  'textTransform',
  'textIndent',
  'tabSize',
  'paddingTop',
  'paddingRight',
  'paddingBottom',
  'paddingLeft',
] as const;

type FieldElement = HTMLInputElement | HTMLTextAreaElement;

interface SpellFieldProps {
  value: string;
  onChange: (value: string) => void;
  /** Zone multiligne (description) plutôt qu'une ligne (résumé). */
  multiline?: boolean;
  className?: string;
  placeholder?: string;
  rows?: number;
  autoFocus?: boolean;
  /** Langues propres au dépôt (paramètres › Messages) ; sinon celles des réglages. */
  languages?: SpellLanguage[];
  /** Début du texte non vérifié (en-tête `feat(ui): ` d'un message conventionnel). */
  ignoreBefore?: number;
  onKeyDown?: (e: React.KeyboardEvent<FieldElement>) => void;
}

/**
 * Champ de texte avec vérification orthographique : un calque transparent, superposé au
 * champ et aligné au pixel près, souligne les mots inconnus (les champs natifs ne
 * permettent pas de styler une partie de leur texte). Clic droit sur un mot souligné :
 * suggestions, ajout au dictionnaire, ignorer.
 */
export function SpellField({
  value,
  onChange,
  multiline,
  languages,
  ignoreBefore = 0,
  ...props
}: SpellFieldProps) {
  const field = useRef<FieldElement>(null);
  const mirror = useRef<HTMLDivElement>(null);
  const all = useMisspellings(value, true, languages);
  const wrong = useMemo(
    () => (ignoreBefore ? all.filter((w) => w.start >= ignoreBefore) : all),
    [all, ignoreBefore],
  );

  // Astuce React : `useLayoutEffect` s'exécute avant que le navigateur ne peigne ; le
  // calque est recalé sur le champ sans clignotement (taille, police, défilement).
  useLayoutEffect(() => {
    const el = field.current;
    const layer = mirror.current;
    if (!el || !layer) return;
    const sync = () => {
      const style = getComputedStyle(el);
      for (const prop of MIRRORED) layer.style[prop] = style[prop];
      Object.assign(layer.style, {
        left: `${el.offsetLeft + el.clientLeft}px`,
        top: `${el.offsetTop + el.clientTop}px`,
        width: `${el.clientWidth}px`,
        height: `${el.clientHeight}px`,
        // Une ligne : texte centré verticalement comme dans un <input>.
        lineHeight: multiline ? style.lineHeight : `${el.clientHeight}px`,
        paddingTop: multiline ? style.paddingTop : '0px',
        paddingBottom: multiline ? style.paddingBottom : '0px',
      });
      layer.scrollTop = el.scrollTop;
      layer.scrollLeft = el.scrollLeft;
    };
    sync();
    const observer = new ResizeObserver(sync);
    observer.observe(el);
    return () => observer.disconnect();
  }, [multiline]);

  // Après chaque saisie : le champ a pu défiler (curseur en fin de ligne).
  useLayoutEffect(() => {
    if (field.current && mirror.current) {
      mirror.current.scrollTop = field.current.scrollTop;
      mirror.current.scrollLeft = field.current.scrollLeft;
    }
  });

  const replace = (token: SpellToken, word: string) => {
    onChange(value.slice(0, token.start) + word + value.slice(token.end));
    const caret = token.start + word.length;
    requestAnimationFrame(() => {
      field.current?.focus();
      field.current?.setSelectionRange(caret, caret);
    });
  };

  const onContextMenu = (e: React.MouseEvent) => {
    const layer = mirror.current;
    if (!layer || !wrong.length) return;
    // Le calque laisse passer la souris ; on le rend « touchable » le temps d'un test.
    layer.style.pointerEvents = 'auto';
    const hit = document.elementFromPoint(e.clientX, e.clientY);
    layer.style.pointerEvents = '';
    const start = hit instanceof HTMLElement ? Number(hit.dataset.start) : NaN;
    const token = wrong.find((w) => w.start === start);
    if (!token) return; // Ailleurs : menu habituel (copier, coller…).
    e.preventDefault();
    const at = { clientX: e.clientX, clientY: e.clientY, preventDefault: () => {} };
    const langs = languages ?? useSettings.getState().spellLanguages;
    void spellChecker.suggest(langs, token.word).then((suggestions) =>
      openMenu(at, [
        `#${token.word}`,
        ...(suggestions.length
          ? suggestions.map((s) => ({ label: s, onClick: () => replace(token, s) }))
          : [{ label: t('spell.noSuggestion'), disabled: true, onClick: () => {} }]),
        '-',
        {
          label: t('spell.addWord'),
          icon: <BookPlus size={15} />,
          onClick: () => addToDictionary(token.word),
        },
        {
          label: t('spell.ignore'),
          icon: <EyeOff size={15} />,
          onClick: () => useSpellIgnored.getState().ignore(token.word),
        },
        '-',
        {
          label: t('spell.disable'),
          icon: <SpellCheck size={15} />,
          onClick: () => useSettings.getState().set({ spellCheck: false }),
        },
      ]),
    );
  };

  const common = {
    ...props,
    value,
    spellCheck: false,
    onContextMenu,
    onScroll: (e: React.UIEvent<FieldElement>) => {
      mirror.current?.scrollTo(e.currentTarget.scrollLeft, e.currentTarget.scrollTop);
    },
  };

  return (
    <div className={`spell-field${multiline ? ' multiline' : ''}`}>
      {multiline ? (
        <textarea
          {...common}
          ref={field as React.RefObject<HTMLTextAreaElement>}
          onChange={(e) => onChange(e.target.value)}
        />
      ) : (
        <input
          {...common}
          ref={field as React.RefObject<HTMLInputElement>}
          onChange={(e) => onChange(e.target.value)}
        />
      )}
      <div ref={mirror} className="spell-mirror" aria-hidden>
        {highlight(value, wrong)}
      </div>
    </div>
  );
}

/** Espace sans largeur : donne une hauteur à un saut de ligne final. */
const ZERO_WIDTH_SPACE = '\u200b';

/** Texte du calque : les mots inconnus dans un <mark> souligné, le reste invisible. */
function highlight(text: string, wrong: SpellToken[]): ReactNode[] {
  const out: ReactNode[] = [];
  let at = 0;
  for (const token of wrong) {
    if (token.start > at) out.push(text.slice(at, token.start));
    out.push(
      <mark key={token.start} className="spell-wrong" data-start={token.start}>
        {token.word}
      </mark>,
    );
    at = token.end;
  }
  // Un saut de ligne final n'occupe pas de hauteur sans caractère après lui.
  out.push(text.slice(at) + ZERO_WIDTH_SPACE);
  return out;
}

/**
 * Entrées de menu : langues vérifiées (cochées) et activation. Avec des langues propres au
 * dépôt (`own`), ce sont elles qui sont cochées et modifiées (`onOwnChange`).
 */
function languageItems(
  own?: SpellLanguage[] | null,
  onOwnChange?: (languages: SpellLanguage[]) => void,
): MenuItem[] {
  const { spellCheck, set } = useSettings.getState();
  const repo = !!own?.length && !!onOwnChange;
  const spellLanguages = repo ? own : useSettings.getState().spellLanguages;
  const toggle = (id: SpellLanguage) => {
    const next = spellLanguages.includes(id)
      ? spellLanguages.filter((l) => l !== id)
      : [...spellLanguages, id];
    if (repo) onOwnChange(next);
    else set({ spellLanguages: next });
  };
  return [
    `#${t(repo ? 'spell.repoLanguages' : 'spell.languages')}`,
    ...SPELL_LANGUAGES.map((l) => ({
      label: l.name,
      icon: spellLanguages.includes(l.id) ? <Check size={15} /> : <span />,
      onClick: () => toggle(l.id),
    })),
    '-',
    {
      label: t(spellCheck ? 'spell.disable' : 'spell.enable'),
      icon: <SpellCheck size={15} />,
      onClick: () => set({ spellCheck: !spellCheck }),
    },
  ];
}

/**
 * Bouton discret des langues vérifiées (« FR · EN »), à côté de la zone de commit. `own` :
 * langues propres au dépôt, modifiées par `onOwnChange`.
 */
export const SpellLanguagesButton = memo(function SpellLanguagesButton({
  own,
  onOwnChange,
}: {
  own?: SpellLanguage[] | null;
  onOwnChange?: (languages: SpellLanguage[]) => void;
}) {
  const tr = useT();
  const on = useSettings((s) => s.spellCheck);
  const global = useSettings((s) => s.spellLanguages);
  const langs = own?.length ? own : global;
  const label = on && langs.length ? langs.map((l) => spellLanguageInfo(l)?.short).join(' · ') : '';
  return (
    <button
      type="button"
      className={`btn small ghost spell-langs${on ? '' : ' off'}`}
      data-tip={tr('spell.button')}
      aria-label={tr('spell.button')}
      onClick={(e) => openMenuBelow(e.currentTarget, languageItems(own, onOwnChange))}
    >
      {on ? <SpellCheck size={14} /> : <Languages size={14} />}
      {label && <span>{label}</span>}
    </button>
  );
});
