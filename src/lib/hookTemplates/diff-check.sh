#!/bin/sh
# pre-commit : refuse les espaces en fin de ligne, les lignes vides en fin de fichier et
# les marqueurs de conflit oubliés (<<<<<<<, >>>>>>>) dans ce qui est indexé.

if ! git diff --cached --check; then
  echo
  echo "Corrigez ces lignes (espaces en trop, marqueurs de conflit) avant de committer."
  exit 1
fi
exit 0
