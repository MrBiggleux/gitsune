# Gitsune — notes pour les agents

Client Git de bureau : Tauri 2 + React 19 / TypeScript (Vite) + moteur Rust (libgit2 embarqué via
`git2`). Windows, macOS et Linux. Voir docs/ARCHITECTURE.md.

- Moteur : `crates/gitsune-core` (sans Tauri, testable seul). Commandes Tauri, comptes, trousseau,
  hébergeurs (GitHub, Azure DevOps, GitLab) : `src-tauri/src/`.
- Interface : `src/` (zustand, @tanstack/react-virtual, motion, lucide-react). Le contrat interface ↔
  moteur est `src/lib/backend/index.ts` + `src/lib/types.ts` ; garder `tauri.ts`, `demo.ts` et les
  commandes Rust (`src-tauri/src/commands.rs`) alignés. Les types Rust sont sérialisés en camelCase
  (énumérations en kebab-case).
- `npm run dev` fait tourner l'interface dans un navigateur avec le moteur de démo (`demo.ts`,
  dépôts simulés) : pratique pour développer et faire des captures.
- Opérations qui modifient un dépôt : passer par `src/lib/actions.ts` (notification + rechargement).
- Vérifications : `npm run format:check && npm run lint && npm run typecheck && npm test` et
  `cargo fmt --all --check && cargo clippy --workspace --all-targets -- -D warnings && cargo test --workspace`
  (sous Linux, `src-tauri` exige `dist/` : `mkdir -p dist && touch dist/index.html`).
- Secrets : jetons et phrases de passe uniquement dans le trousseau du système (crate `keyring`),
  jamais dans un fichier ni envoyés à l'interface.
- Thèmes : palettes en variables CSS (`src/styles/themes.css`, liste dans `src/lib/themes.ts`) ;
  jamais de couleur en dur dans les composants. Couleurs des branches : `--lane-0` à `--lane-9`.
- Textes de l'interface, commentaires et docs en français. Quelques « astuce React : … » en
  commentaire sont bienvenus (l'auteur apprend React).
- Titres de PR / commits en Conventional Commits.
