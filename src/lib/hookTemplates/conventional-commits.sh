#!/bin/sh
# commit-msg : le résumé suit Conventional Commits, « type(portée)!: description »
# (feat, fix, docs, style, refactor, perf, test, build, ci, chore, revert).
# Fusions, reverts et commits fixup!/squash! sont acceptés tels quels.

# Première ligne non vide, hors commentaires de Git (« # » suivi d'une espace) : « #12 »
# est une référence d'issue.
first=$(awk 'NF && !/^#([ \t]|$)/ { print; exit }' "$1")
case "$first" in
  "Merge "* | "Revert "* | "fixup! "* | "squash! "* | "amend! "*) exit 0 ;;
esac
types='feat|fix|docs|style|refactor|perf|test|build|ci|chore|revert'
if ! printf '%s\n' "$first" | grep -Eq "^($types)(\([^)]+\))?!?: .+"; then
  echo "Résumé hors Conventional Commits : « $first »"
  echo "Attendu : type(portée): description, par exemple « fix(api): délai de connexion »."
  exit 1
fi
exit 0
