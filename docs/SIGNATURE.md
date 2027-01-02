# macOS signing and notarization

Without a signature, macOS blocks Gitsune on first launch ("Apple could not verify…");
since macOS 15, you then have to go through System Settings › Privacy & Security.
Signed (**Developer ID Application** certificate) and **notarized** by Apple, the application
opens normally.

CI takes care of it (`release.yml`, `scripts/macos-signing.sh`) as soon as the secrets below
exist; without them, the installer is built unsigned, as before. The embedded Git (Git LFS) is
signed too: Apple refuses to notarize an application with an executable that is not signed by
the same developer. Among them, `git-credential-manager` (.NET) is granted permission to
compile just in time (`scripts/git-credential-manager.entitlements`), without which it no
longer starts; the script runs it after signing it and stops the job if it fails.

## 1. Developer ID Application certificate

It requires the **Account Holder** role of the Apple Developer account.

> The certificate's name ("Developer ID Application: _Name_ (_TEAM_)") is the account's:
> it is the publisher macOS will show. An organization account will show the organization's
> name.

On a Mac, either:

- **Xcode** › Settings › Accounts › _the account_ › Manage Certificates › **+** ›
  "Developer ID Application". The certificate and its private key land in the keychain.
- **developer.apple.com** › Certificates › **+** › "Developer ID Application" (_G2 Sub-CA_
  profile), with a signing request created through Keychain Access › Certificate Assistant ›
  "Request a Certificate From a Certificate Authority" (saved to disk). Then open the
  downloaded `.cer` to add it to the keychain.

Then export it with its private key: Keychain Access › login › **My Certificates** ›
right-click "Developer ID Application: …" › Export › `.p12` format, with a password. For the
secret, in base64:

```sh
base64 -i certificat.p12 | pbcopy
```

The certificate is valid for 5 years; signed applications remain valid after it expires
(timestamped signature).

## 2. Notarization

Preferably an **App Store Connect API key** (independent of a person and of two-factor
authentication): App Store Connect › Users and Access › Integrations ›
**App Store Connect API** (Team Keys) › **+**, "Developer" access. Note the **Issuer ID** and
the **Key ID**, and download the `AuthKey_….p8` file (possible only once).

Otherwise: the Apple ID, an **app-specific password** (appleid.apple.com › Sign-In and
Security › App-Specific Passwords) and the **Team ID** (developer.apple.com › Membership).

## 3. GitHub secrets

Repository › Settings › Secrets and variables › Actions › **New repository secret**:

| Secret                       | Content                                          |
| ---------------------------- | ------------------------------------------------ |
| `APPLE_CERTIFICATE`          | the `.p12` in base64 (step 1)                    |
| `APPLE_CERTIFICATE_PASSWORD` | its password                                     |
| `APPLE_API_ISSUER`           | API key: Issuer ID                               |
| `APPLE_API_KEY`              | API key: Key ID                                  |
| `APPLE_API_PRIVATE_KEY`      | API key: content of the `.p8` file (entire text) |
| `APPLE_ID`                   | _or_ Apple ID                                    |
| `APPLE_PASSWORD`             | _or_ app-specific password                       |
| `APPLE_TEAM_ID`              | _or_ Team ID                                     |

The three `APPLE_API_*` **or** the three `APPLE_ID` / `APPLE_PASSWORD` / `APPLE_TEAM_ID` are
enough for notarization. Without them, the application is signed but not notarized, and
Gatekeeper still blocks it (warning in the job log).

The certificate and its private key are only used by the macOS job of `release.yml`, in a
temporary keychain deleted at the end of the job.

## 4. Verify

Actions › Release › **Run workflow** builds the installers of the ticked platforms (all by
default): without a tag,
without publishing (job artifacts); with the tag of an existing release, they are attached to it.
A release or a tag builds all three installers. In the macOS job log:
"Identité de signature : …", "Git embarqué : N exécutables signés", then notarization by
Tauri. On a Mac, after installation:

```sh
spctl --assess --verbose=4 /Applications/Gitsune.app
# expected: accepted, source=Notarized Developer ID
codesign --verify --deep --strict --verbose=2 /Applications/Gitsune.app
```

# Update signing

Gitsune updates itself from the repository's GitHub releases (`src-tauri/src/updater.rs`,
`tauri-plugin-updater`). Each release carries `latest.json`: the URL and the **signature**
(minisign, the one from `tauri signer`) of each system's package. Only the holder of the
private key can sign; the public key is in `src-tauri/tauri.conf.json`
(`plugins.updater.pubkey`): a package whose signature does not match is never installed.

## 1. Create the key pair (once)

```sh
npx tauri signer generate -w ~/.tauri/gitsune-updates.key
```

Keep the private key and its password in a safe place: without them, no update can be signed
anymore (you would have to publish a version to install by hand with a new public key).
**One key per application**: with another application's key, installed copies reject the
following versions (this happened to the Windows installer of 0.10.0).

## 2. GitHub secrets

Settings › Secrets and variables › Actions:

| Name                                 | Value                            |
| ------------------------------------ | -------------------------------- |
| `TAURI_SIGNING_PRIVATE_KEY`          | content of `gitsune-updates.key` |
| `TAURI_SIGNING_PRIVATE_KEY_PASSWORD` | its password                     |

With them, `release.yml` also builds the update packages
(`src-tauri/tauri.updater.conf.json`, kept separate: a local build does not have the key),
attaches their signatures and completes `latest.json` at the end of each system.

## 3. In the release

Nothing to copy. A release published by hand (`npm run publication -- --release`) has no
`latest.json`: it is not offered as an update. The attached `.sig` files are used by Gitsune
0.11.0 and earlier, which looked for the installer and its signature by name.

# Windows signing (Authenticode)

Without a signature, SmartScreen warns on the installer's first launch and nothing guarantees
its origin. With a code signing certificate (OV or EV, in `.pfx` format), CI (`release.yml`)
signs the NSIS installer and the executables:

| Name                           | Type   | Value                                                                                   |
| ------------------------------ | ------ | --------------------------------------------------------------------------------------- |
| `WINDOWS_CERTIFICATE`          | secret | the `.pfx` in base64 (`[Convert]::ToBase64String([IO.File]::ReadAllBytes('cert.pfx'))`) |
| `WINDOWS_CERTIFICATE_PASSWORD` | secret | its password                                                                            |

The certificate is imported into the runner user's store, and Tauri signs with `signtool`
(certificate thumbprint, SHA-256, DigiCert timestamp) through a
`src-tauri/tauri.windows.conf.json` written during the build. Without these secrets, the
installer stays unsigned, as before. A certificate on a hardware token (recent EV) or Azure
Trusted Signing requires another step (`signCommand`).

# Release pipeline

- Workflow actions **pinned by SHA** (version in a comment); Dependabot
  (`.github/dependabot.yml`) suggests updates once a month, in one PR per ecosystem (actions,
  npm, Cargo; a major version gets its own PR).
- **Pinned embedded Git**: version and expected hashes in `scripts/git-bundle.lock.json`.
  After a version change, run `node scripts/git-bundle.mjs --lock` once (downloads the four
  archives, checks the published hash, records the hashes) and commit the file. On GitHub
  Actions, an archive without a pinned hash is refused.
- **Provenance attestation** of the installers (`actions/attest-build-provenance`): active
  when the repository is public (GitHub only offers it to private repositories with Enterprise
  Cloud).
