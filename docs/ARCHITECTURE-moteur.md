# Architecture du moteur (Rust)

Deux crates dans le workspace Cargo :

| Crate                 | Rôle                                                                                                                               |
| --------------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| `crates/gitsune-core` | Moteur Git, **sans Tauri** : libgit2 (crate `git2`) compilé avec OpenSSL et libssh2, testable seul (`cargo test -p gitsune-core`). |
| `src-tauri`           | Application de bureau : commandes Tauri, comptes et trousseau, API des hébergeurs, surveillance des dépôts.                        |

Les types échangés avec l'interface (`crates/gitsune-core/src/types.rs`) sont le miroir
exact de `src/lib/types.ts` : camelCase, énumérations en kebab-case. Chaque commande Tauri
porte le nom snake_case d'une méthode de `src/lib/backend/index.ts`.

## gitsune-core

Chaque fonction publique prend le chemin du dépôt et l'ouvre (`git2::Repository` ne se
partage pas entre fils ; l'ouverture est peu coûteuse).

| Module      | Contenu                                                                                                                                                                                                                                                                                                                                                                                                      |
| ----------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `error`     | Erreur structurée `{ code, subject?, detail? }` : un code stable (camelCase) que l'interface traduit, l'objet concerné, le message technique brut. Macros `bail!` et `err!`.                                                                                                                                                                                                                                 |
| `types`     | Types sérialisés (voir ci-dessus).                                                                                                                                                                                                                                                                                                                                                                           |
| `repo`      | Ouverture (y compris depuis un sous-dossier), création, informations (HEAD, état, remotes, nombre de changements), références avec écart à la branche suivie, historique (revwalk topologique + date sur toutes les branches, tags et HEAD ; pagination ; remises en option, sans leurs commits internes).                                                                                                   |
| `diff`      | Détail d'un commit (diff avec le premier parent, renommages), diff d'un fichier (commit, index, copie de travail ; binaire, fichier trop gros), état de la copie de travail.                                                                                                                                                                                                                                 |
| `index`     | Indexation/désindexation de fichiers et **de blocs** (diff inversé + `Repository::apply` filtré par bloc), abandon de modifications, commit et modification du dernier commit.                                                                                                                                                                                                                               |
| `ops`       | Extraction (branche locale, branche distante → branche de suivi, commit détaché), branches, fusion (avance rapide, `--no-ff`, conflits laissés avec MERGE_HEAD), rebase (`git2::Rebase`), cherry-pick, revert, reset, tags, et opération en cours : continuer, sauter, annuler.                                                                                                                              |
| `conflicts` | Fichiers en conflit (base, nôtre, leur, contenu avec marqueurs, libellés des côtés selon l'opération) ; résolution par contenu ou par côté.                                                                                                                                                                                                                                                                  |
| `stash`     | Remises : liste, création (avec fichiers non suivis), application, retrait, suppression.                                                                                                                                                                                                                                                                                                                     |
| `remote`    | Remotes, récupération (avec élagage), tirage (fusion ou rebase), poussée (branche suivie créée au besoin, tags, « force with lease »), suppression de branche distante, clonage. Authentification par le trait `CredentialProvider` : agent SSH, clé du compte, clés usuelles de `~/.ssh`, jeton HTTPS, puis assistants d'identification de Git ; essais bornés. Progression limitée à un évènement / 80 ms. |
| `flow`      | Git Flow compatible `git flow` (AVH) : mêmes clés `gitflow.*`, init, start, finish (fusions `--no-ff`, tag des releases et hotfix).                                                                                                                                                                                                                                                                          |
| `lfs`       | Motifs LFS du `.gitattributes`, et `git lfs pull` via le Git embarqué (`GitRuntime`, voir `scripts/git-bundle.mjs`) ou celui du PATH ; le jeton passe par `GIT_CONFIG_*`, jamais par les arguments.                                                                                                                                                                                                          |
| `hosted`    | Reconnaissance de l'hébergeur d'une URL de remote : GitHub (et Enterprise), Azure DevOps (toutes les formes d'URL), GitLab (sous-groupes), Bitbucket, générique.                                                                                                                                                                                                                                             |
| `stats`     | Accueil : résumé des dépôts récents, activité (commits par jour, heure locale, filtrés par adresses), dossier de clonage par défaut.                                                                                                                                                                                                                                                                         |
| `ssh`       | Clés de `~/.ssh` (empreinte SHA256) et création de clés ed25519 chiffrées (permissions 600).                                                                                                                                                                                                                                                                                                                 |

## src-tauri

| Module        | Contenu                                                                                                                                                                                                                    |
| ------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `commands`    | Les commandes. Le travail Git tourne dans `spawn_blocking` ; progression sur `gitsune://progress`.                                                                                                                         |
| `accounts`    | Comptes (GitHub, Azure DevOps, GitLab…) dans `accounts.json` (dossier de configuration) ; choix du compte d'une URL (compte imposé, sinon hôte, organisation Azure, propriétaire).                                         |
| `secrets`     | Jetons et phrases de passe dans le trousseau du système (crate `keyring` : Gestionnaire d'identification Windows, Trousseau macOS, Secret Service sous Linux), avec cache mémoire. Jamais en clair sur le disque.          |
| `credentials` | `CredentialProvider` concret, à partir des comptes et du trousseau.                                                                                                                                                        |
| `providers`   | API des hébergeurs (reqwest, rustls) : vérification d'un compte, dépôts du compte, pull requests avec revues et checks (GitHub en GraphQL, Azure DevOps, GitLab), envoi d'une clé SSH. Les jetons ne quittent jamais Rust. |
| `watch`       | Surveillance récursive des dépôts ouverts (notify, regroupement 400 ms) ; ignore les fichiers ignorés par `.gitignore` et les objets de `.git` ; émet `gitsune://repo-changed`.                                            |

## Vérifications

```sh
mkdir -p dist && touch dist/index.html   # Linux : generate_context! exige dist/
cargo fmt --all --check
cargo clippy --workspace --all-targets -- -D warnings
cargo test --workspace
```
