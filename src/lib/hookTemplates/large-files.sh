#!/bin/sh
# pre-commit : refuse les fichiers indexés trop gros, à placer plutôt dans Git LFS.
# Limite en octets réglable : git config gitsune.maxFileSize 10485760 (5 Mo par défaut).

limit=$(git config --get gitsune.maxFileSize)
[ -n "$limit" ] || limit=5242880
status=0
git diff --cached --name-only --diff-filter=AM | {
  while IFS= read -r file; do
    size=$(git cat-file -s ":$file" 2>/dev/null) || continue
    if [ "$size" -gt "$limit" ]; then
      echo "Trop gros ($size octets, limite $limit) : $file"
      status=1
    fi
  done
  if [ "$status" = 1 ]; then
    echo "Suivez ces fichiers avec Git LFS (paramètres du dépôt › LFS) ou relevez la limite."
  fi
  exit "$status"
}
