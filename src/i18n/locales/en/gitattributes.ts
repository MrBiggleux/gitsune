import type { Messages } from '../../index';

export const gitattributes: Messages['gitattributes'] = {
  desc: 'Line endings, binary files, LFS, diff and merge by file type. The file is changed on disk, without a commit: the .gitattributes change will show up in the current changes.',
  targetHints: {
    gitattributes: 'At the repository root, shared with others (to commit).',
    info: 'Local to this copy of the repository, never shared; overrides .gitattributes.',
  },
  templates: {
    auto: 'Normalized line endings (text=auto)',
    unix: 'Unix scripts in LF',
    windows: 'Windows scripts in CRLF',
    dotnet: '.NET / C#',
    web: 'Web (TypeScript, CSS, HTML, Markdown)',
    images: 'Binary images and PDFs',
    lfs: 'Large files in Git LFS',
    generated: 'Generated files (no diff)',
    union: 'CHANGELOG merged by union',
    export: 'Excluded from archives (export-ignore)',
  },
  line: 'line {line}',
  problems: {
    negative: 'Negative patterns (!) are not allowed in .gitattributes: Git ignores the line.',
    directory:
      'A directory pattern (trailing /) matches no file: it does not apply to its content.',
    noAttributes: 'Pattern without attributes: the line has no effect.',
    quoted: 'Quoted pattern: not evaluated in the preview.',
    fix: 'Replace with {pattern}',
  },
  preview: {
    title: 'Rules and matching files',
    tracked: { one: '{count} tracked file', other: '{count} tracked files' },
    noRules: 'No rules: add some or start from a template.',
    none: 'no file',
    more: { one: '… and {count} more', other: '… and {count} more' },
  },
  probe: {
    placeholder: 'Test a path: src/app.tsx',
    none: 'No attributes for this path.',
    fromLine: 'Line {line}',
    fromMacro: 'Line {line}, through the {macro} macro',
  },
  renormalize: {
    action: 'Renormalize',
    hint: 'Re-index tracked files with the current rules (git add --renormalize .)',
    title: 'Renormalize tracked files?',
    message:
      'Every tracked file is read again and re-indexed with the saved attributes (line endings, LFS…), like “git add --renormalize .”. Files whose indexed content changes will show up in the staged changes, to commit. Current changes to these files are staged too.',
    confirm: 'Renormalize',
    banner:
      'Line-ending or filter rules changed: renormalize to apply them to files already tracked.',
    later: 'Later',
    done: {
      one: '{count} file renormalized: to commit',
      other: '{count} files renormalized: to commit',
    },
    nothing: 'Tracked files already follow the rules',
    failed: 'Renormalization failed',
  },
  confirmLeave: 'Attributes have unsaved changes.',
};
