# Signature et notarisation macOS

Sans signature, macOS bloque Gitsune au premier lancement (« Apple ne peut pas vérifier… ») ;
depuis macOS 15, il faut alors passer par Réglages Système › Confidentialité et sécurité.
Signée (certificat **Developer ID Application**) et **notarisée** par Apple, l'application
s'ouvre normalement.

La CI s'en charge (`release.yml`, `scripts/macos-signing.sh`) dès que les secrets ci-dessous
existent ; sans eux, l'installateur est construit sans signature, comme avant. Le Git
embarqué (Git LFS) est signé aussi : Apple refuse de notariser une application dont un
exécutable n'est pas signé par le même développeur. Parmi eux, `git-credential-manager` (.NET)
reçoit l'autorisation de compiler à la volée (`scripts/git-credential-manager.entitlements`),
sans laquelle il ne démarre plus ; le script le lance après l'avoir signé et arrête le job s'il
échoue.

## 1. Certificat Developer ID Application

Il faut le rôle **Account Holder** du compte Apple Developer.

> Le nom du certificat (« Developer ID Application : _Nom_ (_ÉQUIPE_) ») est celui du compte :
> c'est l'éditeur qu'affichera macOS. Un compte d'organisation affichera le nom de
> l'organisation.

Sur un Mac, au choix :

- **Xcode** › Réglages › Comptes › _le compte_ › Gérer les certificats › **+** ›
  « Developer ID Application ». Le certificat et sa clé privée arrivent dans le trousseau.
- **developer.apple.com** › Certificates › **+** › « Developer ID Application » (profil
  _G2 Sub-CA_), avec une demande de signature créée par Trousseaux d'accès › Assistant de
  certification › « Demander un certificat à une autorité de certification » (enregistrée
  sur le disque). Ouvrir ensuite le `.cer` téléchargé pour l'ajouter au trousseau.

Puis l'exporter avec sa clé privée : Trousseaux d'accès › session › **Mes certificats** ›
clic droit sur « Developer ID Application : … » › Exporter › format `.p12`, avec un mot de
passe. Pour le secret, en base64 :

```sh
base64 -i certificat.p12 | pbcopy
```

Le certificat vaut 5 ans ; les applications signées restent valides après son expiration
(signature horodatée).

## 2. Notarisation

De préférence une **clé d'API App Store Connect** (indépendante d'une personne et de la
double authentification) : App Store Connect › Utilisateurs et accès › Intégrations ›
**Clés de l'API App Store Connect** (clés d'équipe) › **+**, accès « Developer ». Noter
l'**ID de l'émetteur** (Issuer ID) et l'**ID de la clé**, et télécharger le fichier
`AuthKey_….p8` (une seule fois possible).

Sinon : l'identifiant Apple, un **mot de passe pour application** (appleid.apple.com ›
Connexion et sécurité › Mots de passe pour app) et l'**identifiant d'équipe** (Team ID,
developer.apple.com › Membership).

## 3. Secrets GitHub

Dépôt › Settings › Secrets and variables › Actions › **New repository secret** :

| Secret                       | Contenu                                             |
| ---------------------------- | --------------------------------------------------- |
| `APPLE_CERTIFICATE`          | le `.p12` en base64 (étape 1)                       |
| `APPLE_CERTIFICATE_PASSWORD` | son mot de passe                                    |
| `APPLE_API_ISSUER`           | clé d'API : ID de l'émetteur                        |
| `APPLE_API_KEY`              | clé d'API : ID de la clé                            |
| `APPLE_API_PRIVATE_KEY`      | clé d'API : contenu du fichier `.p8` (texte entier) |
| `APPLE_ID`                   | _ou_ identifiant Apple                              |
| `APPLE_PASSWORD`             | _ou_ mot de passe pour application                  |
| `APPLE_TEAM_ID`              | _ou_ identifiant d'équipe                           |

Les trois `APPLE_API_*` **ou** les trois `APPLE_ID` / `APPLE_PASSWORD` / `APPLE_TEAM_ID`
suffisent pour la notarisation. Sans eux, l'application est signée mais pas notarisée, et
Gatekeeper la bloque encore (avertissement dans le journal du job).

Le certificat et sa clé privée ne sont utilisés que par le job macOS de `release.yml`, dans
un trousseau temporaire supprimé à la fin du job.

## 4. Vérifier

Actions › Release › **Run workflow** construit les installateurs des plateformes cochées
(toutes par défaut) : sans tag,
sans publier (artefacts du job) ; avec le tag d'une release existante, ils lui sont attachés.
Une release ou un tag construit les trois installateurs. Dans le journal du job macOS :
« Identité de signature : … », « Git embarqué : N exécutables signés », puis la
notarisation par Tauri. Sur un Mac, après installation :

```sh
spctl --assess --verbose=4 /Applications/Gitsune.app
# attendu : accepted, source=Notarized Developer ID
codesign --verify --deep --strict --verbose=2 /Applications/Gitsune.app
```

# Signature des mises à jour

Gitsune se met à jour depuis les releases GitHub du dépôt (`src-tauri/src/updater.rs`) : il
lit l'API des releases, télécharge l'installateur de son système et en vérifie la taille et
l'empreinte SHA-256 publiées par GitHub (`digest` de l'asset). L'empreinte ne protège que
d'un fichier abîmé : si la release était remplacée (compte ou jeton compromis), elle le
serait avec elle. La **signature** (minisign, celle de
`tauri signer`) protège de ce cas : seul le détenteur de la clé privée peut signer, et la clé
publique est compilée dans Gitsune. Dès qu'elle y est, une mise à jour sans signature valide
est refusée.

## 1. Créer la paire de clés (une fois)

```sh
npx tauri signer generate -w ~/.tauri/gitsune-updates.key
```

Garder la clé privée et son mot de passe en lieu sûr : sans eux, plus aucune mise à jour ne
pourra être signée (il faudrait publier une version à installer à la main avec une nouvelle
clé publique).

## 2. Secrets et variable GitHub

Settings › Secrets and variables › Actions :

| Nom                                  | Type         | Valeur                                            |
| ------------------------------------ | ------------ | ------------------------------------------------- |
| `TAURI_SIGNING_PRIVATE_KEY`          | secret       | contenu de `gitsune-updates.key`                  |
| `TAURI_SIGNING_PRIVATE_KEY_PASSWORD` | secret       | son mot de passe                                  |
| `GITSUNE_UPDATE_PUBKEY`              | **variable** | contenu de `gitsune-updates.key.pub` (pas secret) |

La CI (`release.yml`) compile alors la clé publique dans Gitsune et signe chaque
installateur : `Gitsune_x.y.z_x64-setup.exe.sig` à côté de l'installateur, dans la release
GitHub (et dans les artefacts d'une exécution manuelle).

## 3. Dans la release

Rien à copier : Gitsune cherche le `.sig` parmi les assets de la release, sous le nom de
l'installateur suivi de `.sig`. Une release publiée à la main (`npm run publication --
--release`) doit donc joindre aussi les `.sig`. Tant que la clé publique n'est pas compilée
(variable absente), Gitsune vérifie seulement l'empreinte ; la pastille du dialogue de mise
à jour indique « Empreinte vérifiée » au lieu de « Signée ».

# Signature Windows (Authenticode)

Sans signature, SmartScreen avertit au premier lancement de l'installateur et rien ne
garantit son origine. Avec un certificat de signature de code (OV ou EV, au format `.pfx`),
la CI (`release.yml`) signe l'installateur NSIS et les exécutables :

| Nom                            | Type   | Valeur                                                                                 |
| ------------------------------ | ------ | -------------------------------------------------------------------------------------- |
| `WINDOWS_CERTIFICATE`          | secret | le `.pfx` en base64 (`[Convert]::ToBase64String([IO.File]::ReadAllBytes('cert.pfx'))`) |
| `WINDOWS_CERTIFICATE_PASSWORD` | secret | son mot de passe                                                                       |

Le certificat est importé dans le magasin de l'utilisateur du runner, et Tauri signe avec
`signtool` (empreinte du certificat, SHA-256, horodatage DigiCert) via un
`src-tauri/tauri.windows.conf.json` écrit pendant la construction. Sans ces secrets,
l'installateur reste non signé, comme avant. Un certificat sur jeton matériel (EV récents) ou
Azure Trusted Signing demande une autre étape (`signCommand`).

# Chaîne de publication

- Actions des workflows **épinglées par SHA** (version en commentaire) ; Dependabot
  (`.github/dependabot.yml`) propose les mises à jour une fois par mois, en une seule PR.
- **Git embarqué figé** : version et empreintes attendues dans
  `scripts/git-bundle.lock.json`. Après un changement de version, lancer une fois
  `node scripts/git-bundle.mjs --lock` (télécharge les quatre archives, vérifie l'empreinte
  publiée, note les empreintes) et commiter le fichier.
- **Attestation de provenance** des installateurs (`actions/attest-build-provenance`) : active
  quand le dépôt est public (GitHub ne la propose aux dépôts privés qu'avec Enterprise Cloud).
