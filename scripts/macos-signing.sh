#!/usr/bin/env bash
# Signature et notarisation de l'application macOS, en CI (release.yml). Sans le secret
# APPLE_CERTIFICATE, ne fait rien : l'installateur est construit sans signature.
# Marche à suivre et secrets : docs/SIGNATURE.md.
#
#   scripts/macos-signing.sh setup    trousseau temporaire, certificat importé, Git embarqué
#                                     signé, variables pour Tauri (GITHUB_ENV)
#   scripts/macos-signing.sh cleanup  supprime le trousseau temporaire
#
# Variables lues (secrets) :
#   APPLE_CERTIFICATE           certificat « Developer ID Application » (.p12 en base64)
#   APPLE_CERTIFICATE_PASSWORD  mot de passe du .p12
#   Notarisation, au choix :
#   APPLE_API_ISSUER, APPLE_API_KEY, APPLE_API_PRIVATE_KEY  clé d'API App Store Connect
#                                                           (contenu du fichier .p8)
#   APPLE_ID, APPLE_PASSWORD, APPLE_TEAM_ID                 identifiant Apple et mot de
#                                                           passe pour application
set -euo pipefail

KEYCHAIN="${RUNNER_TEMP:-/tmp}/gitsune-signature.keychain-db"
GIT_DIR_BUNDLED="src-tauri/resources/git"
GCM_ENTITLEMENTS="scripts/git-credential-manager.entitlements"

# Variable pour les étapes suivantes du job (masquée dans les journaux si c'est un secret).
export_env() {
  echo "$1=$2" >> "$GITHUB_ENV"
}

setup() {
  if [[ -z "${APPLE_CERTIFICATE:-}" ]]; then
    echo "::notice::Pas de certificat Apple (secret APPLE_CERTIFICATE) : application non signée."
    exit 0
  fi

  # Trousseau temporaire, déverrouillé pour la durée du job, ajouté à la liste de recherche
  # (codesign et Tauri y trouvent l'identité).
  local password
  password="$(openssl rand -base64 24)"
  echo "::add-mask::$password"
  local p12="${RUNNER_TEMP:-/tmp}/gitsune-certificat.p12"
  echo "$APPLE_CERTIFICATE" | base64 --decode > "$p12"
  security create-keychain -p "$password" "$KEYCHAIN"
  security set-keychain-settings -lut 21600 "$KEYCHAIN"
  security unlock-keychain -p "$password" "$KEYCHAIN"
  security import "$p12" -P "${APPLE_CERTIFICATE_PASSWORD:-}" -A -t cert -f pkcs12 -k "$KEYCHAIN"
  rm -f "$p12"
  # Sans cela, codesign demanderait l'autorisation d'utiliser la clé (fenêtre impossible en CI).
  security set-key-partition-list -S apple-tool:,apple: -s -k "$password" "$KEYCHAIN" > /dev/null
  # shellcheck disable=SC2046 # liste de trousseaux : un mot par trousseau
  security list-keychains -d user -s "$KEYCHAIN" $(security list-keychains -d user | tr -d '"')

  # Identité : empreinte SHA-1 du certificat « Developer ID Application » importé.
  local identity
  identity="$(security find-identity -v -p codesigning "$KEYCHAIN" |
    awk '/Developer ID Application/ { print $2; exit }')"
  if [[ -z "$identity" ]]; then
    echo "::error::Aucun certificat « Developer ID Application » dans APPLE_CERTIFICATE."
    exit 1
  fi
  echo "Identité de signature : $(security find-identity -v -p codesigning "$KEYCHAIN" |
    grep "$identity" | grep -o '"[^"]*"' | head -1)"
  export_env APPLE_SIGNING_IDENTITY "$identity"

  # Git embarqué (Git LFS) : Apple refuse de notariser une application dont un exécutable
  # n'est pas signé par le même développeur. Chaque fichier Mach-O est signé avec le
  # « hardened runtime » et un horodatage, comme l'application elle-même.
  if [[ -d "$GIT_DIR_BUNDLED" ]]; then
    local count=0 gcm=""
    while IFS= read -r -d '' file; do
      if file -b "$file" | grep -q 'Mach-O'; then
        # git-credential-manager est un programme .NET : sans l'autorisation de compiler à la
        # volée, il ne démarre plus sous le « hardened runtime ».
        if [[ "$(basename "$file")" == git-credential-manager ]]; then
          gcm="$file"
          codesign --force --options runtime --timestamp --entitlements "$GCM_ENTITLEMENTS" \
            --sign "$identity" "$file"
        else
          codesign --force --options runtime --timestamp --sign "$identity" "$file"
        fi
        count=$((count + 1))
      fi
    done < <(find "$GIT_DIR_BUNDLED" -type f -print0)
    echo "Git embarqué : $count exécutables signés."
    # Une fois toutes ses bibliothèques signées : il doit encore démarrer.
    if [[ -n "$gcm" ]] && ! "$gcm" --version; then
      echo "::error::git-credential-manager ne démarre plus une fois signé."
      exit 1
    fi
  fi

  # Notarisation : clé d'API App Store Connect (de préférence), sinon identifiant Apple.
  if [[ -n "${APPLE_API_KEY:-}" && -n "${APPLE_API_ISSUER:-}" && -n "${APPLE_API_PRIVATE_KEY:-}" ]]; then
    local key="${RUNNER_TEMP:-/tmp}/private_keys/AuthKey_${APPLE_API_KEY}.p8"
    mkdir -p "$(dirname "$key")"
    printf '%s\n' "$APPLE_API_PRIVATE_KEY" > "$key"
    export_env APPLE_API_ISSUER "$APPLE_API_ISSUER"
    export_env APPLE_API_KEY "$APPLE_API_KEY"
    export_env APPLE_API_KEY_PATH "$key"
    echo "Notarisation : clé d'API App Store Connect."
  elif [[ -n "${APPLE_ID:-}" && -n "${APPLE_PASSWORD:-}" && -n "${APPLE_TEAM_ID:-}" ]]; then
    export_env APPLE_ID "$APPLE_ID"
    export_env APPLE_PASSWORD "$APPLE_PASSWORD"
    export_env APPLE_TEAM_ID "$APPLE_TEAM_ID"
    echo "Notarisation : identifiant Apple."
  else
    echo "::warning::Application signée mais non notarisée (secrets de notarisation absents) : Gatekeeper la bloquera quand même."
  fi
}

cleanup() {
  if [[ -f "$KEYCHAIN" ]]; then
    security delete-keychain "$KEYCHAIN" || true
  fi
  rm -rf "${RUNNER_TEMP:-/tmp}/private_keys"
}

case "${1:-}" in
  setup) setup ;;
  cleanup) cleanup ;;
  *)
    echo "Usage : $0 setup|cleanup" >&2
    exit 2
    ;;
esac
