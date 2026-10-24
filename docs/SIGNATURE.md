# Signature et notarisation macOS

Sans signature, macOS bloque Gitsune au premier lancement (« Apple ne peut pas vérifier… ») ;
depuis macOS 15, il faut alors passer par Réglages Système › Confidentialité et sécurité.
Signée (certificat **Developer ID Application**) et **notarisée** par Apple, l'application
s'ouvre normalement.

La CI s'en charge (`release.yml`, `scripts/macos-signing.sh`) dès que les secrets ci-dessous
existent ; sans eux, l'installateur est construit sans signature, comme avant. Le Git
embarqué (Git LFS) est signé aussi : Apple refuse de notariser une application dont un
exécutable n'est pas signé par le même développeur.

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

Actions › Release › **Run workflow** construit les installateurs sans publier (artefacts du
job ; le job macOS compte ×10 dans les minutes Actions). Dans le journal du job macOS :
« Identité de signature : … », « Git embarqué : N exécutables signés », puis la
notarisation par Tauri. Sur un Mac, après installation :

```sh
spctl --assess --verbose=4 /Applications/Gitsune.app
# attendu : accepted, source=Notarized Developer ID
codesign --verify --deep --strict --verbose=2 /Applications/Gitsune.app
```
