// Vérifie le découpage du build : les moteurs (`tauri`, `demo`) sont chargés par un
// `await import` depuis lib/backend/index.ts. Si l'un d'eux importait (même indirectement)
// le morceau qui l'attend, les deux s'attendraient et l'interface ne démarrerait jamais :
// page blanche, sans erreur, dans l'application de bureau ou dans le navigateur.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const dir = 'dist/assets';
const chunks = new Map(
  readdirSync(dir)
    .filter((f) => f.endsWith('.js'))
    .map((f) => [f, readFileSync(join(dir, f), 'utf8')]),
);
// Imports statiques d'un morceau (`import … from "./x.js"`, `import "./x.js"`), guillemets
// simples, doubles ou obliques (le minifieur choisit).
const staticImports = (code) =>
  [...code.matchAll(/(?:from|import)\s*["'`]\.\/([\w.-]+\.js)["'`]/g)].map((m) => m[1]);
const reachable = (start) => {
  const seen = new Set();
  const stack = [start];
  while (stack.length) {
    const f = stack.pop();
    if (seen.has(f) || !chunks.has(f)) continue;
    seen.add(f);
    stack.push(...staticImports(chunks.get(f)));
  }
  return seen;
};

let problems = 0;
for (const engine of ['tauri', 'demo']) {
  const file = [...chunks.keys()].find((f) => f.startsWith(`${engine}-`));
  if (!file) {
    console.error(`check-bundle : morceau « ${engine} » introuvable dans ${dir}`);
    problems++;
    continue;
  }
  // Morceaux qui le chargent dynamiquement : ils ne doivent pas être atteignables depuis lui.
  const loaders = [...chunks].filter(([, code]) =>
    new RegExp(`import\\(\\s*["'\`]\\./${file.replace(/[.$]/g, '\\$&')}["'\`]`).test(code),
  );
  const deps = reachable(file);
  for (const [loader] of loaders) {
    if (deps.has(loader)) {
      console.error(
        `check-bundle : « ${file} » dépend de « ${loader} », qui le charge par un await import (blocage au démarrage).`,
      );
      problems++;
    }
  }
}
if (problems) process.exit(1);
console.log('check-bundle : découpage des moteurs correct');
