/**
 * Éditeur de code (CodeMirror 6) : numéros de ligne, coloration aux couleurs du thème
 * (classes `syn-*`, comme les diffs), annuler/refaire, recherche (Ctrl+F), parenthèses
 * appariées, indentation à la tabulation et auto-complétion fournie par l'appelant.
 *
 * Lourd : n'est importé que par des vues chargées à la demande (`React.lazy`).
 */
import {
  autocompletion,
  closeBrackets,
  closeBracketsKeymap,
  completeAnyWord,
  startCompletion,
  type CompletionSource,
} from '@codemirror/autocomplete';
import { defaultKeymap, history, historyKeymap, indentWithTab } from '@codemirror/commands';
import {
  bracketMatching,
  HighlightStyle,
  indentOnInput,
  indentUnit,
  StreamLanguage,
  syntaxHighlighting,
  type StreamParser,
} from '@codemirror/language';
import { javascript } from '@codemirror/legacy-modes/mode/javascript';
import { perl } from '@codemirror/legacy-modes/mode/perl';
import { powerShell } from '@codemirror/legacy-modes/mode/powershell';
import { python } from '@codemirror/legacy-modes/mode/python';
import { ruby } from '@codemirror/legacy-modes/mode/ruby';
import { shell } from '@codemirror/legacy-modes/mode/shell';
import { highlightSelectionMatches, search, searchKeymap } from '@codemirror/search';
import { Compartment, EditorState, Prec, type Extension } from '@codemirror/state';
import {
  EditorView,
  highlightActiveLine,
  highlightActiveLineGutter,
  highlightSpecialChars,
  keymap,
  lineNumbers,
  placeholder as placeholderText,
  tooltips,
} from '@codemirror/view';
import { tags } from '@lezer/highlight';
import { useEffect, useRef } from 'react';
import type { ScriptLanguage } from '../lib/hooks';
import { isCompletionKey } from '../lib/shortcuts';

const PARSERS: Record<ScriptLanguage, StreamParser<unknown>> = {
  shell: shell as StreamParser<unknown>,
  python: python as StreamParser<unknown>,
  javascript: javascript as StreamParser<unknown>,
  ruby: ruby as StreamParser<unknown>,
  perl: perl as StreamParser<unknown>,
  powershell: powerShell as StreamParser<unknown>,
};
const languages = new Map<ScriptLanguage, Extension>();
const languageOf = (name: ScriptLanguage) => {
  let language = languages.get(name);
  if (!language) languages.set(name, (language = StreamLanguage.define(PARSERS[name])));
  return language;
};

/** Jetons CodeMirror → classes du thème (code.css), les mêmes que la coloration des diffs. */
const highlight = HighlightStyle.define([
  { tag: [tags.keyword, tags.controlKeyword, tags.definitionKeyword], class: 'syn-keyword' },
  { tag: [tags.string, tags.special(tags.string), tags.regexp], class: 'syn-string' },
  { tag: [tags.number, tags.bool, tags.atom], class: 'syn-number' },
  { tag: [tags.comment, tags.meta], class: 'syn-comment' },
  { tag: [tags.typeName, tags.className, tags.namespace], class: 'syn-type' },
  {
    tag: [tags.function(tags.variableName), tags.standard(tags.variableName)],
    class: 'syn-method',
  },
  {
    tag: [tags.propertyName, tags.attributeName, tags.definition(tags.variableName)],
    class: 'syn-key',
  },
  { tag: [tags.special(tags.variableName), tags.constant(tags.name)], class: 'syn-constant' },
  { tag: [tags.url, tags.link], class: 'syn-path' },
  { tag: [tags.operator, tags.punctuation, tags.bracket], class: 'syn-punct' },
]);

/** Couleurs : uniquement les variables du thème (themes.css). */
const theme = EditorView.theme({
  '&': {
    height: '100%',
    color: 'var(--text)',
    backgroundColor: 'var(--bg-elev-2)',
    fontSize: 'var(--code-size)',
  },
  '&.cm-focused': { outline: 'none' },
  '.cm-scroller': { fontFamily: 'var(--font-code)', lineHeight: '1.55' },
  '.cm-content': { caretColor: 'var(--accent)' },
  '.cm-cursor, .cm-dropCursor': { borderLeftColor: 'var(--accent)' },
  '.cm-gutters': {
    backgroundColor: 'var(--bg-elev)',
    color: 'var(--text-faint)',
    borderRight: '1px solid var(--border)',
  },
  '.cm-activeLine': { backgroundColor: 'var(--row-alt)' },
  '.cm-activeLineGutter': { backgroundColor: 'var(--bg-hover)', color: 'var(--text-muted)' },
  '.cm-selectionMatch': { backgroundColor: 'var(--accent-soft)' },
  '&.cm-focused .cm-matchingBracket': {
    backgroundColor: 'var(--accent-soft)',
    outline: '1px solid var(--border-strong)',
  },
  '.cm-placeholder': { color: 'var(--text-faint)' },
  '.cm-searchMatch': { backgroundColor: 'var(--highlight)', color: 'var(--highlight-text)' },
  '.cm-panels': {
    backgroundColor: 'var(--bg-elev)',
    color: 'var(--text)',
    borderTop: '1px solid var(--border)',
  },
  '.cm-panels .cm-textfield, .cm-panels .cm-button': {
    color: 'var(--text)',
    backgroundColor: 'var(--bg-elev-2)',
    backgroundImage: 'none',
    border: '1px solid var(--border)',
    borderRadius: 'var(--radius-sm)',
  },
  // Les bulles sont posées dans <body> (au-dessus du dialogue) : `&` garde le thème.
  '&.cm-tooltip, .cm-tooltip': {
    zIndex: '1000',
    color: 'var(--text)',
    backgroundColor: 'var(--bg-elev-2)',
    border: '1px solid var(--border-strong)',
    borderRadius: 'var(--radius-sm)',
    boxShadow: 'var(--shadow)',
  },
  '.cm-tooltip.cm-tooltip-autocomplete > ul': {
    fontFamily: 'var(--font-code)',
    maxHeight: '16em',
  },
  '.cm-tooltip.cm-tooltip-autocomplete > ul > li': { padding: '2px 8px' },
  '.cm-tooltip.cm-tooltip-autocomplete > ul > li[aria-selected]': {
    backgroundColor: 'var(--accent-soft)',
    color: 'var(--text)',
  },
  '.cm-completionDetail': { color: 'var(--text-muted)', fontStyle: 'normal', marginLeft: '1em' },
  '.cm-completionMatchedText': { color: 'var(--accent)', textDecoration: 'none' },
  '.cm-completionIcon': { color: 'var(--text-faint)' },
});

export interface CodeEditorProps {
  value: string;
  onChange: (value: string) => void;
  language: ScriptLanguage;
  /** Propositions propres (sinon : mots déjà présents dans le texte). */
  completions?: CompletionSource;
  readOnly?: boolean;
  /** Ctrl+S / Cmd+S. */
  onSave?: () => void;
  placeholder?: string;
  'aria-label'?: string;
}

/**
 * Astuce React : CodeMirror gère lui-même son DOM. On le crée une seule fois (effet sans
 * dépendance) dans un `<div>` que React ne touche plus, puis on lui transmet les
 * changements de props par des « compartiments » reconfigurables, sans le recréer.
 */
export function CodeEditor({
  value,
  onChange,
  language,
  completions,
  readOnly = false,
  onSave,
  placeholder,
  'aria-label': ariaLabel,
}: CodeEditorProps) {
  const host = useRef<HTMLDivElement>(null);
  const view = useRef<EditorView | null>(null);
  const compartments = useRef({
    language: new Compartment(),
    completion: new Compartment(),
    readOnly: new Compartment(),
  });
  // Dernières fonctions reçues, lues par CodeMirror sans le reconfigurer à chaque rendu.
  const handlers = useRef({ onChange, onSave });
  useEffect(() => {
    handlers.current = { onChange, onSave };
  });

  useEffect(() => {
    const c = compartments.current;
    const editor = new EditorView({
      parent: host.current!,
      state: EditorState.create({
        doc: value,
        extensions: [
          lineNumbers(),
          highlightActiveLineGutter(),
          highlightSpecialChars(),
          history(),
          indentOnInput(),
          indentUnit.of('  '),
          bracketMatching(),
          closeBrackets(),
          highlightActiveLine(),
          highlightSelectionMatches(),
          search({ top: true }),
          syntaxHighlighting(highlight),
          tooltips({ parent: document.body }),
          theme,
          placeholderText(placeholder ?? ''),
          c.language.of(languageOf(language)),
          c.completion.of(
            autocompletion({ override: [completions ?? completeAnyWord], icons: true }),
          ),
          c.readOnly.of(EditorState.readOnly.of(readOnly)),
          // Propositions (Ctrl+Espace, ⌥I sur macOS) reconnues à la touche physique, avant
          // les raccourcis de CodeMirror : ⌥I est une touche morte sur un clavier Mac.
          Prec.highest(
            EditorView.domEventHandlers({
              keydown: (event, editor) => {
                if (!isCompletionKey(event)) return false;
                event.preventDefault();
                startCompletion(editor);
                return true;
              },
            }),
          ),
          EditorView.contentAttributes.of({ 'aria-label': ariaLabel ?? '', spellcheck: 'false' }),
          keymap.of([
            {
              key: 'Mod-s',
              preventDefault: true,
              run: () => {
                handlers.current.onSave?.();
                return true;
              },
            },
            ...closeBracketsKeymap,
            ...searchKeymap,
            ...historyKeymap,
            indentWithTab,
            ...defaultKeymap,
          ]),
          EditorView.updateListener.of((update) => {
            if (update.docChanged) handlers.current.onChange(update.state.doc.toString());
          }),
        ],
      }),
    });
    view.current = editor;
    return () => {
      editor.destroy();
      view.current = null;
    };
    // Créé une seule fois ; les props suivantes passent par les effets ci-dessous.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Texte remplacé de l'extérieur (fichier relu, modèle) : on l'applique à l'éditeur.
  useEffect(() => {
    const editor = view.current;
    if (editor && editor.state.doc.toString() !== value)
      editor.dispatch({ changes: { from: 0, to: editor.state.doc.length, insert: value } });
  }, [value]);

  useEffect(() => {
    view.current?.dispatch({
      effects: compartments.current.language.reconfigure(languageOf(language)),
    });
  }, [language]);

  useEffect(() => {
    view.current?.dispatch({
      effects: compartments.current.completion.reconfigure(
        autocompletion({ override: [completions ?? completeAnyWord], icons: true }),
      ),
    });
  }, [completions]);

  useEffect(() => {
    view.current?.dispatch({
      effects: compartments.current.readOnly.reconfigure(EditorState.readOnly.of(readOnly)),
    });
  }, [readOnly]);

  // `data-own-escape` : Échap ferme la liste de propositions, pas le dialogue.
  return <div ref={host} className="code-editor" data-own-escape />;
}
