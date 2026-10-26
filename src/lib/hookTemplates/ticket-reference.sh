#!/bin/sh
# commit-msg : le message commence par une référence de ticket. Motif (expression
# régulière étendue) réglable par dépôt ou pour tous :
#   git config gitsune.ticketPattern '^PROJ-[0-9]+'
# Par défaut : Jira (ABC-123), Azure Boards (AB#123) ou GitHub (#123), en tête du message.
# Fusions, reverts et commits fixup!/squash! sont acceptés tels quels.

pattern=$(git config --get gitsune.ticketPattern)
[ -n "$pattern" ] || pattern='^([A-Z][A-Z0-9]+-[0-9]+|AB#[0-9]+|#[0-9]+)'

# Première ligne non vide, hors commentaires de Git (« # » suivi d'une espace) : « #12 »
# est une référence d'issue.
first=$(awk 'NF && !/^#([ \t]|$)/ { print; exit }' "$1")
case "$first" in
  "Merge "* | "Revert "* | "fixup! "* | "squash! "* | "amend! "*) exit 0 ;;
esac

if ! printf '%s\n' "$first" | grep -Eq -- "$pattern"; then
  echo "Le message doit commencer par une référence de ticket (par exemple « ABC-123 : … »)."
  echo "Motif attendu : $pattern"
  echo "Pour le changer : git config gitsune.ticketPattern '<motif>'"
  exit 1
fi
exit 0
