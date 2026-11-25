/**
 * Démo de la vue Sécurité : alertes GitHub Advanced Security (code scanning de la branche par
 * défaut, de la PR d'une branche, aucune analyse pour les autres branches ; Dependabot ;
 * secret scanning refusé, comme pour un développeur sans droit d'administration) et un
 * rapport SARIF produit « en CI ». Données fixes, sur des fichiers qui existent dans le
 * dépôt de démo (le blame s'ouvre à la bonne ligne).
 */
import type {
  AlertSeverity,
  ArtifactList,
  CodeAlertState,
  CodeScanningAlert,
  DependencyReview,
  SarifReport,
  SecurityAlert,
} from '../types';

const NOW = Math.floor(Date.UTC(2026, 10, 20, 9, 30) / 1000);
const DAY = 86_400;
const REPO = 'https://github.com/MrBiggleux/gitsune';

interface DemoAlertSpec {
  number: number;
  severity: AlertSeverity;
  ruleId: string;
  ruleName: string;
  description: string;
  path: string;
  line: number;
  message: string;
  /** Présente seulement dans la PR (introduite par la branche). */
  prOnly?: boolean;
  /** Corrigée dans la PR (encore ouverte sur la branche par défaut). */
  prFixed?: boolean;
  tags?: string[];
}

const SPECS: DemoAlertSpec[] = [
  {
    number: 14,
    severity: 'high',
    ruleId: 'js/xss-through-dom',
    ruleName: 'DOM text reinterpreted as HTML',
    description: 'Texte du DOM réinterprété comme du HTML',
    path: 'src/components/CommitGraph.tsx',
    line: 84,
    message: 'Le texte d’un nœud du DOM est réinterprété comme du HTML sans échappement.',
    tags: ['security', 'external/cwe/cwe-079'],
  },
  {
    number: 9,
    severity: 'medium',
    ruleId: 'js/incomplete-sanitization',
    ruleName: 'Incomplete string escaping or encoding',
    description: 'Échappement incomplet d’une chaîne',
    path: 'src/lib/graph.ts',
    line: 31,
    message: "Cette substitution ne remplace que la première occurrence de « ' ».",
    prFixed: true,
    tags: ['security', 'external/cwe/cwe-116'],
  },
  {
    number: 21,
    severity: 'critical',
    ruleId: 'js/code-injection',
    ruleName: 'Code injection',
    description: 'Code construit depuis une entrée utilisateur',
    path: 'src/lib/graph.ts',
    line: 58,
    message: 'Ce code est construit à partir d’une valeur fournie par l’utilisateur.',
    prOnly: true,
    tags: ['security', 'external/cwe/cwe-094'],
  },
  {
    number: 6,
    severity: 'low',
    ruleId: 'js/unused-local-variable',
    ruleName: 'Unused variable, import, function or class',
    description: 'Variable inutilisée',
    path: 'src/styles/app.css',
    line: 12,
    message: 'La variable « themeVars » n’est jamais utilisée.',
    tags: ['maintainability'],
  },
];

const RULE_LEVEL: Record<AlertSeverity, string> = {
  critical: 'error',
  high: 'error',
  medium: 'warning',
  low: 'note',
  note: 'note',
};

function alertOf(
  spec: DemoAlertSpec,
  reference: string,
  withHelp: boolean,
  state: CodeAlertState = 'open',
): CodeScanningAlert {
  return {
    number: spec.number,
    state,
    severity: spec.severity,
    rule: {
      id: spec.ruleId,
      name: spec.ruleName,
      description: spec.description,
      fullDescription: spec.description,
      severity: RULE_LEVEL[spec.severity],
      securitySeverityLevel: spec.tags?.includes('security') ? spec.severity : null,
      tags: spec.tags ?? [],
      help: withHelp
        ? `# ${spec.ruleName}\n\n${spec.description}.\n\n## Recommandation\n\nÉchappez la valeur avant de l’utiliser, ou passez par une API qui ne l’interprète pas.\n\n\`\`\`ts\nelement.textContent = value; // au lieu de innerHTML\n\`\`\``
        : null,
      helpUri: `https://codeql.github.com/codeql-query-help/javascript/${spec.ruleId.replace('/', '-')}/`,
    },
    tool: { name: 'CodeQL', version: '2.23.4', guid: null },
    mostRecentInstance: {
      ref: reference,
      analysisKey: '.github/workflows/codeql.yml:analyze',
      category: '/language:javascript-typescript',
      environment: null,
      state,
      commitSha: null,
      message: spec.message,
      location: {
        path: spec.path,
        startLine: spec.line,
        endLine: spec.line,
        startColumn: 5,
        endColumn: 40,
      },
      classifications: [],
      htmlUrl: `${REPO}/security/code-scanning/${spec.number}`,
    },
    url: `${REPO}/security/code-scanning/${spec.number}`,
    createdAt: NOW - spec.number * DAY,
    updatedAt: NOW - DAY,
    fixedAt: state === 'fixed' ? NOW - DAY : null,
    dismissedAt: null,
    dismissedBy: null,
    dismissedReason: null,
    dismissedComment: null,
  };
}

/**
 * Alertes de `reference` : la branche par défaut (`null`, `refs/heads/develop`), une PR
 * (`refs/pull/…/merge` : une alerte introduite par la branche, une autre corrigée) ;
 * ailleurs, aucune analyse (`null`, que la démo transforme en erreur comme GitHub).
 */
export function demoCodeScanning(
  reference: string | null,
  state: CodeAlertState = 'open',
): CodeScanningAlert[] | null {
  const ref = reference ?? 'refs/heads/develop';
  const pr = /^refs\/pull\/\d+\/merge$/.test(ref);
  if (!pr && ref !== 'refs/heads/develop' && ref !== 'refs/heads/main') return null;
  if (state === 'fixed')
    return pr ? SPECS.filter((s) => s.prFixed).map((s) => alertOf(s, ref, false, 'fixed')) : [];
  return SPECS.filter((s) => (pr ? !s.prFixed : !s.prOnly)).map((s) => alertOf(s, ref, false));
}

/** Détail d'une alerte (aide de la règle comprise). */
export function demoCodeScanningAlert(number: number): CodeScanningAlert | null {
  const spec = SPECS.find((s) => s.number === number);
  return spec ? alertOf(spec, 'refs/heads/develop', true) : null;
}

/** Alertes Dependabot ouvertes (branche par défaut). */
export const DEMO_DEPENDABOT: SecurityAlert[] = [
  {
    kind: 'dependabot',
    number: 31,
    severity: 'high',
    title: 'vite (CVE-2026-31125)',
    location: 'package-lock.json',
    state: 'open',
    url: `${REPO}/security/dependabot/31`,
  },
  {
    kind: 'dependabot',
    number: 28,
    severity: 'medium',
    title: 'serde_json (GHSA-7x9q-2m4c-hw3p)',
    location: 'Cargo.lock',
    state: 'open',
    url: `${REPO}/security/dependabot/28`,
  },
  {
    kind: 'dependabot',
    number: 22,
    severity: 'low',
    title: 'brace-expansion (CVE-2025-5889)',
    location: 'package-lock.json',
    state: 'open',
    url: `${REPO}/security/dependabot/22`,
  },
];

/** Dependency review de démo : une dépendance vulnérable ajoutée, une mise à jour, un retrait. */
export function demoDependencyReview(): DependencyReview {
  const change = (
    changeType: 'added' | 'removed',
    name: string,
    version: string,
    vulnerable = false,
  ) => ({
    changeType,
    manifest: 'package-lock.json',
    ecosystem: 'npm',
    name,
    version,
    packageUrl: `pkg:npm/${name}@${version}`,
    license: 'MIT',
    sourceRepositoryUrl: `https://github.com/example/${name}`,
    scope: 'runtime',
    vulnerabilities: vulnerable
      ? [
          {
            severity: 'high' as const,
            ghsaId: 'GHSA-4w2v-q235-vp99',
            summary: 'Pollution du prototype par une clé « __proto__ »',
            url: 'https://github.com/advisories/GHSA-4w2v-q235-vp99',
          },
        ]
      : [],
  });
  return {
    changes: [
      change('added', 'lodash.merge', '4.6.1', true),
      change('added', 'marked', '15.0.4'),
      change('removed', 'marked', '12.0.2'),
      change('removed', 'left-pad', '1.3.0'),
    ],
    snapshotWarnings: null,
  };
}

/** Artefacts de démo d'une branche : les SARIF de CodeQL et des journaux (sans SARIF). */
export function demoArtifacts(branch: string): ArtifactList {
  const artifact = (id: number, name: string, size: number) => ({
    id,
    name,
    size,
    expired: false,
    createdAt: NOW - id * 3600,
    expiresAt: NOW + 89 * DAY,
    runId: 9100 + id,
    branch,
    headSha: 'a1b2c3d4e5f60718293a4b5c6d7e8f9012345678',
  });
  return {
    items: [artifact(1, 'codeql-sarif', 184_320), artifact(2, 'build-logs', 2_621_440)],
    truncated: false,
  };
}

/** Rapport SARIF de démo : une analyse CodeQL faite en CI, dépôt sans GHAS. */
export const DEMO_SARIF: SarifReport = {
  tools: [{ name: 'CodeQL', version: '2.23.4', category: '/language:csharp' }],
  rules: [
    {
      id: 'cs/sql-injection',
      tool: 'codeql/csharp-queries',
      name: 'SqlInjection',
      shortDescription: 'Requête SQL construite depuis une entrée utilisateur',
      fullDescription:
        'Construire une requête SQL depuis une entrée utilisateur permet d’y injecter du code.',
      helpText: null,
      helpMarkdown:
        '# Injection SQL\n\nUtilisez des **requêtes paramétrées** plutôt que de concaténer des valeurs.\n\n```csharp\ncmd.Parameters.AddWithValue("@id", id);\n```',
      helpUri: 'https://codeql.github.com/codeql-query-help/csharp/cs-sql-injection/',
      level: 'error',
      securitySeverity: 8.8,
      severity: 'high',
      precision: 'high',
      tags: ['security', 'external/cwe/cwe-089'],
      kind: 'path-problem',
    },
    {
      id: 'cs/hardcoded-credentials',
      tool: 'codeql/csharp-queries',
      name: 'HardcodedCredentials',
      shortDescription: 'Identifiants écrits en dur',
      fullDescription: 'Un mot de passe ou une clé est écrit en clair dans le code.',
      helpText: 'Gardez les secrets hors du code : coffre, variables d’environnement.',
      helpMarkdown: null,
      helpUri: null,
      level: 'warning',
      securitySeverity: 9.8,
      severity: 'critical',
      precision: 'medium',
      tags: ['security', 'external/cwe/cwe-798'],
      kind: 'problem',
    },
  ],
  findings: [
    {
      key: 'cs/sql-injection:a1b2',
      ruleId: 'cs/sql-injection',
      tool: 'CodeQL',
      category: '/language:csharp',
      level: 'error',
      severity: 'high',
      securitySeverity: 8.8,
      message: 'Cette requête SQL dépend d’une valeur fournie par l’utilisateur.',
      location: {
        id: null,
        path: 'src/lib/graph.ts',
        startLine: 40,
        startColumn: 9,
        endLine: 40,
        endColumn: 52,
        message: null,
        snippet: null,
      },
      related: [],
      flows: [
        {
          message: null,
          steps: [
            {
              id: null,
              path: 'src/components/CommitGraph.tsx',
              startLine: 120,
              startColumn: 15,
              endLine: 120,
              endColumn: 30,
              message: 'Valeur reçue de la requête HTTP',
              snippet: null,
            },
            {
              id: null,
              path: 'src/lib/graph.ts',
              startLine: 22,
              startColumn: 11,
              endLine: 22,
              endColumn: 26,
              message: 'Passée à buildQuery',
              snippet: null,
            },
            {
              id: null,
              path: 'src/lib/graph.ts',
              startLine: 40,
              startColumn: 9,
              endLine: 40,
              endColumn: 52,
              message: 'Concaténée dans la requête SQL',
              snippet: null,
            },
          ],
        },
      ],
      fingerprint: 'a1b2',
      suppressed: false,
      suppressionJustification: null,
      baselineState: null,
      run: 0,
    },
    {
      key: 'cs/hardcoded-credentials:c3d4',
      ruleId: 'cs/hardcoded-credentials',
      tool: 'CodeQL',
      category: '/language:csharp',
      level: 'warning',
      severity: 'critical',
      securitySeverity: 9.8,
      message: 'Le mot de passe de la base est écrit en dur.',
      location: {
        id: null,
        path: 'src/styles/app.css',
        startLine: 8,
        startColumn: 3,
        endLine: 8,
        endColumn: 40,
        message: null,
        snippet: null,
      },
      related: [],
      flows: [],
      fingerprint: 'c3d4',
      suppressed: false,
      suppressionJustification: null,
      baselineState: null,
      run: 0,
    },
  ],
};
