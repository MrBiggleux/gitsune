#!/bin/sh
# pre-commit : refuse les secrets évidents dans les lignes ajoutées — clés privées, clés
# d'accès AWS, jetons GitHub, Slack, Anthropic, OpenAI, Google. Un faux positif se
# contourne une fois avec « Continuer sans hooks ».

patterns='-----BEGIN ([A-Z]+ )?PRIVATE KEY-----|AKIA[0-9A-Z]{16}|gh[pousr]_[A-Za-z0-9]{36}|github_pat_[A-Za-z0-9_]{40,}|xox[abprs]-[A-Za-z0-9-]{10,}|sk-ant-[A-Za-z0-9_-]{20,}|sk-(proj-)?[A-Za-z0-9]{32,}|AIza[0-9A-Za-z_-]{35}'
found=$(git diff --cached -U0 --diff-filter=ACM | grep -E '^\+[^+]' | grep -Eo -- "$patterns" | cut -c1-12)
if [ -n "$found" ]; then
  echo "Secret probable dans les lignes ajoutées :"
  printf '%s\n' "$found" | sed 's/$/…/' | sort -u
  echo "Retirez-le (et révoquez-le s'il a déjà été partagé)."
  exit 1
fi
exit 0
