#!/bin/sh
# pre-commit : vérifie la mise en forme des fichiers C# indexés avec « dotnet format »
# (règles du .editorconfig). Sans le SDK .NET, rien n'est vérifié.

command -v dotnet >/dev/null 2>&1 || exit 0
set -f
old=$IFS
IFS='
'
# shellcheck disable=SC2046 # découpage voulu : un fichier par ligne (IFS)
set -- $(git diff --cached --name-only --diff-filter=ACMR -- '*.cs')
IFS=$old
[ $# -gt 0 ] || exit 0
if ! dotnet format --verify-no-changes --include "$@"; then
  echo "Fichiers C# mal formatés : lancez « dotnet format » puis indexez-les de nouveau."
  exit 1
fi
exit 0
