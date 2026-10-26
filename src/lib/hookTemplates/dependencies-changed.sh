#!/bin/sh
# post-merge : après un pull ou une fusion, signale les fichiers de dépendances modifiés
# (paquets npm, NuGet, Cargo…) : pensez à restaurer les dépendances.

changed=$(git diff-tree -r --name-only --no-commit-id ORIG_HEAD HEAD 2>/dev/null |
  grep -E '(^|/)(package-lock\.json|yarn\.lock|pnpm-lock\.yaml|packages\.lock\.json|Directory\.Packages\.props|[^/]+\.csproj|Cargo\.lock|requirements\.txt|poetry\.lock)$')
if [ -n "$changed" ]; then
  echo "Dépendances modifiées par la fusion :"
  printf '%s\n' "$changed" | sed 's/^/  /'
  echo "Pensez à les restaurer (npm install, dotnet restore, cargo build…)."
fi
exit 0
