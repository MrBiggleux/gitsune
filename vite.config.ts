/// <reference types="vitest/config" />
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

// Version affichée dans « À propos » : celle de package.json (aussi celle de Tauri).
const { version } = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8'));

// Kit du Bestiaire (sous-module `vendor/bestiaire`, docs/ARCHITECTURE.md) : paquets
// `@bestiaire/*` lus depuis leurs sources.
const kit = fileURLToPath(new URL('./vendor/bestiaire/packages', import.meta.url));

// Tauri attend un port fixe ; TAURI_DEV_HOST sert au développement sur mobile/réseau.
const host = process.env.TAURI_DEV_HOST;

export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: [{ find: /^@bestiaire\/([^/]+)$/, replacement: `${kit}/$1/src/index.ts` }],
    // Une seule copie de React, celle de l'application.
    dedupe: ['react', 'react-dom'],
  },
  define: { __APP_VERSION__: JSON.stringify(version) },
  clearScreen: false,
  server: {
    port: 1420,
    strictPort: true,
    host: host || false,
    hmr: host ? { protocol: 'ws', host, port: 1421 } : undefined,
    watch: { ignored: ['**/src-tauri/**', '**/target/**', '**/vendor/bestiaire/target/**'] },
  },
  envPrefix: ['VITE_', 'TAURI_ENV_'],
  build: {
    target: 'es2022',
    sourcemap: !!process.env.TAURI_ENV_DEBUG,
    rolldownOptions: {
      output: {
        // Vues chargées à la demande (`React.lazy`) : sans regroupement, chaque icône ou
        // module partagé devient un petit fichier, et le démarrage en charge des dizaines.
        codeSplitting: {
          groups: [
            // Motifs de branches et de dépôts, hiérarchie des règles : partagés par des stores
            // et le moteur de démo ; dans leur propre fichier, sinon ils
            // rejoindraient le fichier commun (« app ») que le moteur ne doit pas importer
            // (voir plus bas).
            {
              name: 'branchPatterns',
              test: /[\\/]src[\\/]lib[\\/](branchPatterns|ruleLevels|repoPattern)\.ts/,
              priority: 3,
            },
            // Types et constantes du contrat, mentions d'issues : partagés par les moteurs et
            // par des vues chargées à la demande ; sans morceau à eux, ils peuvent finir dans
            // le fichier commun (« app ») que le moteur ne doit pas importer.
            {
              name: 'contract',
              test: /[\\/]src[\\/]lib[\\/](types|issueMentions)\.ts/,
              priority: 3,
            },
            // Prism et CodeMirror (éditeur des hooks) restent à part : chargés à la demande.
            {
              name: 'vendor',
              test: /node_modules[\\/](?!prismjs|@codemirror|@lezer|@marijn|style-mod|w3c-keyname|crelt)/,
              priority: 2,
            },
            // Modules de l'application partagés par plusieurs morceaux : un seul fichier. Sauf
            // la coloration (hors du démarrage) et ce dont les moteurs (`demo.ts`, `tauri.ts`)
            // dépendent : `lib/backend/index.ts` les charge par un `await import` ; si le moteur
            // dépendait du fichier commun qui attend ce chargement, les deux s'attendraient
            // l'un l'autre et l'interface ne démarrerait jamais.
            {
              name: 'app',
              test: (id: string) =>
                /[\\/]src[\\/]/.test(id) &&
                !/[\\/]src[\\/]lib[\\/](highlight[\\/]|backend[\\/](?!index\.ts)|types\.ts|issueMentions\.ts|branchPatterns\.ts|ruleLevels\.ts|repoPattern\.ts|gitignore\.ts|gitattributes\.ts|hooks\.ts|aiAssistants\.ts|managedBlocks\.ts)/.test(
                  id,
                ),
              minShareCount: 2,
              priority: 1,
            },
          ],
        },
      },
    },
  },
  test: {
    include: ['src/**/*.test.ts', 'scripts/**/*.test.mjs'],
    // Palettes lues par lib/themes.test.ts (contrastes) ; les autres styles restent ignorés.
    css: { include: /themes\.css/ },
  },
});
