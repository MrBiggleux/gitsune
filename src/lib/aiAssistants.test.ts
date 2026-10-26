import { describe, expect, it } from 'vitest';
import {
  AI_TEMPLATES,
  claudeImporting,
  frontmatterFields,
  importsAgents,
  matchCatalogue,
  parseFrontmatter,
  setFrontmatterField,
  withBody,
  slugify,
} from './aiAssistants';

describe('catalogue des assistants', () => {
  it('reconnaît instructions, skills, prompts et réglages', () => {
    expect(matchCatalogue('AGENTS.md')).toMatchObject({
      kind: 'instructions',
      tools: ['codex', 'copilot', 'cursor'],
      scope: null,
    });
    expect(matchCatalogue('docs/api/CLAUDE.md')).toMatchObject({
      tools: ['claude'],
      scope: 'docs/api',
    });
    // `.claude/CLAUDE.md` est une instruction racine, pas un fichier imbriqué.
    expect(matchCatalogue('.claude/CLAUDE.md')?.scope).toBeNull();
    expect(matchCatalogue('.github/instructions/rust.instructions.md')?.tools).toEqual(['copilot']);
    expect(matchCatalogue('.claude/skills/revue/SKILL.md')?.kind).toBe('skill');
    expect(matchCatalogue('.claude/skills/revue/scripts/a.sh')).toBeNull();
    expect(matchCatalogue('.claude/commands/outils/release.md')?.kind).toBe('prompt');
    expect(matchCatalogue('.github/prompts/sous/x.prompt.md')).toBeNull();
    expect(matchCatalogue('CLAUDE.local.md')?.local).toBe(true);
    expect(matchCatalogue('README.md')).toBeNull();
  });
});

describe('en-tête YAML', () => {
  const skill = '---\nname: revue\ndescription: >\n  Relit un diff\n  avant la PR.\n---\n# Revue\n';

  it('lit les champs utiles et le corps', () => {
    const { fields, body, hasHeader } = parseFrontmatter(skill);
    expect(hasHeader).toBe(true);
    expect(fields).toEqual({ name: 'revue', description: 'Relit un diff avant la PR.' });
    expect(body).toBe('# Revue\n');
    expect(parseFrontmatter('globs: x\n').hasHeader).toBe(false);
    expect(parseFrontmatter('---\r\nglobs: ["*.ts", "*.tsx"]\r\n---\r\n').fields.applyTo).toBe(
      '*.ts, *.tsx',
    );
  });

  it('remplace le corps et garde l’en-tête', () => {
    const text = '---\nname: a\ndescription: b\n---\n# Titre\n';
    expect(withBody(text, '# Autre\n')).toBe('---\nname: a\ndescription: b\n---\n# Autre\n');
    expect(withBody('sans en-tête', 'corps')).toBe('corps');
  });

  it('modifie un champ sans toucher au reste', () => {
    const next = setFrontmatterField(skill, 'description', 'Une ligne : courte');
    expect(next).toBe('---\nname: revue\ndescription: "Une ligne : courte"\n---\n# Revue\n');
    expect(setFrontmatterField(next, 'name', 'revue-code')).toContain('name: revue-code\n');
    // Champ vidé : retiré ; en-tête vide : retiré aussi.
    expect(setFrontmatterField('---\nname: x\n---\nCorps', 'name', '')).toBe('Corps');
    // Pas d'en-tête : il est ajouté.
    expect(setFrontmatterField('Corps', 'applyTo', 'src/**/*.ts')).toBe(
      '---\napplyTo: src/**/*.ts\n---\nCorps',
    );
  });

  it('propose les champs selon le fichier', () => {
    expect(frontmatterFields('.github/skills/a/SKILL.md').map((f) => f.field)).toEqual([
      'name',
      'description',
    ]);
    expect(frontmatterFields('.cursor/rules/ts.mdc').map((f) => f.key)).toEqual([
      'description',
      'globs',
    ]);
    expect(frontmatterFields('AGENTS.md')).toEqual([]);
  });
});

describe('modèles et source unique', () => {
  it('crée des chemins et des en-têtes valides', () => {
    expect(slugify('Revue de sécurité !')).toBe('revue-de-securite');
    const skill = AI_TEMPLATES.find((t) => t.id === 'claudeSkill')!;
    expect(skill.path(slugify('Revue de sécurité'))).toBe(
      '.claude/skills/revue-de-securite/SKILL.md',
    );
    expect(parseFrontmatter(skill.content('Revue de sécurité', '')).fields.name).toBe(
      'revue-de-securite',
    );
    const scoped = AI_TEMPLATES.find((t) => t.id === 'copilotPath')!;
    const content = scoped.content('Tests', 'src/**/*.test.ts');
    expect(parseFrontmatter(content).fields.applyTo).toBe('src/**/*.test.ts');
    expect(matchCatalogue(scoped.path('tests'))?.kind).toBe('instructions');
    // Chaque modèle crée un fichier que le catalogue reconnaît.
    for (const tpl of AI_TEMPLATES) expect(matchCatalogue(tpl.path('x'))?.kind).toBe(tpl.kind);
  });

  it('reconnaît un CLAUDE.md qui importe AGENTS.md', () => {
    expect(importsAgents(claudeImporting())).toBe(true);
    expect(importsAgents('# Notes\n\n@./AGENTS.md\n')).toBe(true);
    expect(importsAgents('Voir @AGENTS.md pour le reste.')).toBe(false);
  });
});
