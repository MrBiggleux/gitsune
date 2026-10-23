/** Attributs (.gitattributes, .git/info/attributes). */
export const gitattributes = {
  desc: 'Fins de ligne, fichiers binaires, LFS, diff et fusion par type de fichier. Le fichier est modifié sur le disque, sans commit : le changement de .gitattributes apparaîtra dans les modifications en cours.',
  targetHints: {
    gitattributes: 'À la racine du dépôt, partagé avec les autres (à commiter).',
    info: 'Local à cette copie du dépôt, jamais partagé ; l’emporte sur .gitattributes.',
  },
  templates: {
    auto: 'Fins de ligne normalisées (text=auto)',
    unix: 'Scripts Unix en LF',
    windows: 'Scripts Windows en CRLF',
    dotnet: '.NET / C#',
    web: 'Web (TypeScript, CSS, HTML, Markdown)',
    images: 'Images et PDF binaires',
    lfs: 'Fichiers lourds dans Git LFS',
    generated: 'Fichiers générés (sans diff)',
    union: 'CHANGELOG fusionné par union',
    export: 'Exclus des archives (export-ignore)',
  },
  line: 'ligne {line}',
  problems: {
    negative:
      'Les motifs négatifs (!) ne sont pas permis dans .gitattributes : Git ignore la ligne.',
    directory:
      'Un motif de dossier (/ final) ne concerne aucun fichier : il ne s’applique pas à son contenu.',
    noAttributes: 'Motif sans attribut : la ligne n’a aucun effet.',
    quoted: 'Motif entre guillemets : non évalué dans l’aperçu.',
    fix: 'Remplacer par {pattern}',
  },
  preview: {
    title: 'Règles et fichiers concernés',
    tracked: { one: '{count} fichier suivi', other: '{count} fichiers suivis' },
    noRules: 'Aucune règle : ajoutez-en ou partez d’un modèle.',
    none: 'aucun fichier',
    more: { one: '… et {count} autre', other: '… et {count} autres' },
  },
  probe: {
    placeholder: 'Tester un chemin : src/app.tsx',
    none: 'Aucun attribut pour ce chemin.',
    fromLine: 'Ligne {line}',
    fromMacro: 'Ligne {line}, par la macro {macro}',
  },
  renormalize: {
    action: 'Renormaliser',
    hint: 'Réindexe les fichiers suivis selon les règles en place (git add --renormalize .)',
    title: 'Renormaliser les fichiers suivis ?',
    message:
      'Chaque fichier suivi est relu et indexé de nouveau selon les attributs enregistrés (fins de ligne, LFS…), comme « git add --renormalize . ». Les fichiers dont le contenu indexé change apparaîtront dans les modifications indexées, à commiter. Les modifications en cours de ces fichiers sont indexées aussi.',
    confirm: 'Renormaliser',
    banner:
      'Les règles de fins de ligne ou de filtres ont changé : renormalisez pour les appliquer aux fichiers déjà suivis.',
    later: 'Plus tard',
    done: {
      one: '{count} fichier renormalisé : à commiter',
      other: '{count} fichiers renormalisés : à commiter',
    },
    nothing: 'Les fichiers suivis respectent déjà les règles',
    failed: 'Renormalisation impossible',
  },
  confirmLeave: 'Des attributs ont des modifications non enregistrées.',
};
