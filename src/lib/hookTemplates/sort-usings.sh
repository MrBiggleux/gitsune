#!/bin/sh
# Trie les directives using des fichiers C# indexés (moins de conflits, plus faciles à
# résoudre) : global using, puis System*, les autres espaces de noms, using static et les
# alias, chacun par ordre alphabétique ; doublons retirés. Le fichier est corrigé dans
# l'index et, s'il n'a pas d'autre modification en cours, dans la copie de travail.
# Seul le premier bloc de using est trié ; un commentaire ou un #if l'interrompt.

# shellcheck disable=SC2016 # programme awk : ses $ ne sont pas ceux du shell
sort_usings='
function clean(s) { sub(/\r$/, "", s); sub(/^[ \t]+/, "", s); sub(/[ \t]+$/, "", s); return s }
function directive(t) {
  return t ~ /^(global[ \t]+)?using[ \t]+(static[ \t]+)?[A-Za-z_@][A-Za-z0-9_.@]*([ \t]*=[ \t]*[^;()]+)?[ \t]*;$/
}
function key(t,   g, n) {
  g = 2
  if (t ~ /^global[ \t]/) g = 0
  else if (t ~ /^using[ \t]+static[ \t]/) g = 3
  else if (t ~ /^using[ \t]+[A-Za-z_@][A-Za-z0-9_.@]*[ \t]*=/) g = 4
  else if (t ~ /^using[ \t]+System[ \t]*[.;]/) g = 1
  n = t; sub(/^(global[ \t]+)?using[ \t]+(static[ \t]+)?/, "", n); sub(/[ \t]*;$/, "", n)
  return g " " tolower(n)
}
{ line[NR] = $0 }
END {
  for (s = 1; s <= NR && !directive(clean(line[s])); s++) {}
  if (s > NR) exit 3
  n = 0
  for (e = s; e <= NR; e++) {
    t = clean(line[e])
    if (t == "") continue
    if (!directive(t)) break
    if (t in seen) continue
    seen[t] = 1
    n++; text[n] = line[e]; k[n] = key(t)
  }
  # Fin du bloc : avant les lignes vides qui le suivent.
  for (e--; e > s && clean(line[e]) == ""; e--) {}
  for (i = 2; i <= n; i++) {
    v = text[i]; w = k[i]
    for (j = i - 1; j >= 1 && k[j] > w; j--) { text[j + 1] = text[j]; k[j + 1] = k[j] }
    text[j + 1] = v; k[j + 1] = w
  }
  changed = (e - s + 1 != n)
  for (i = 1; i <= n && !changed; i++) if (line[s + i - 1] != text[i]) changed = 1
  if (!changed) exit 3
  for (i = 1; i < s; i++) print line[i]
  for (i = 1; i <= n; i++) print text[i]
  for (i = e + 1; i <= NR; i++) print line[i]
}'

git diff --cached --name-only --diff-filter=ACMR -- '*.cs' | while IFS= read -r file; do
  tmp=$(mktemp) || exit 1
  git show ":$file" | awk "$sort_usings" > "$tmp"
  case $? in
    3) rm -f "$tmp"; continue ;;
    0) ;;
    *) rm -f "$tmp"; exit 1 ;;
  esac
  clean=0
  git diff --quiet -- "$file" && clean=1
  blob=$(git hash-object -w -- "$tmp") || exit 1
  mode=$(git ls-files -s -- "$file" | cut -d' ' -f1)
  git update-index --cacheinfo "$mode,$blob,$file" || exit 1
  [ "$clean" = 1 ] && git checkout-index -f -- "$file"
  rm -f "$tmp"
  echo "using triés : $file"
done || exit 1

exit 0
