#!/bin/sh
# prepare-commit-msg : ajoute en tête du message la référence de ticket tirée du nom de la
# branche (feature/ABC-123-pagination → « ABC-123 ») si le message ne la contient pas déjà.
# Rien pour une fusion, un squash ou un amend.

case "$2" in merge | squash | commit) exit 0 ;; esac
branch=$(git symbolic-ref --short -q HEAD) || exit 0
ticket=$(printf '%s\n' "$branch" | grep -Eo '[A-Z][A-Z0-9]+-[0-9]+' | head -n 1)
[ -n "$ticket" ] || exit 0
grep -q -- "$ticket" "$1" && exit 0

tmp=$(mktemp) || exit 1
{ printf '%s ' "$ticket"; cat "$1"; } > "$tmp" && cat "$tmp" > "$1"
rm -f "$tmp"
exit 0
