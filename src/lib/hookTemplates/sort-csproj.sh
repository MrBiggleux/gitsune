#!/bin/sh
# Trie les éléments des ItemGroup des projets .NET indexés (.csproj, .vbproj, .fsproj,
# .props, .targets) : PackageReference, ProjectReference, Compile, None… par type puis par
# Include (ou Update), doublons retirés. Un ItemGroup dont un élément tient sur plusieurs
# lignes (métadonnées) ou contient un commentaire est laissé tel quel. Corrigé dans l'index
# et, sans autre modification en cours, dans la copie de travail.

# shellcheck disable=SC2016 # programme awk : ses $ ne sont pas ceux du shell
sort_items='
function clean(s) { sub(/\r$/, "", s); sub(/^[ \t]+/, "", s); sub(/[ \t]+$/, "", s); return s }
function single(t) {
  if (t !~ /^<[A-Za-z]/) return 0
  return t ~ /\/>$/ || t ~ /^<[A-Za-z][A-Za-z0-9._-]*[ \t>][^<]*<\/[A-Za-z][A-Za-z0-9._-]*>$/
}
function key(t,   name, item) {
  name = t; sub(/^</, "", name); sub(/[ \t\/>].*$/, "", name)
  item = ""
  if (match(t, /(Include|Update|Remove)="[^"]*"/)) item = substr(t, RSTART, RLENGTH)
  sub(/^[A-Za-z]+="/, "", item)
  return tolower(name) " " tolower(item)
}
function flush(   i, j, v, w, changed) {
  if (!ok || n == 0) { for (i = 1; i <= m; i++) print raw[i]; return }
  for (i = 2; i <= n; i++) {
    v = text[i]; w = k[i]
    for (j = i - 1; j >= 1 && k[j] > w; j--) { text[j + 1] = text[j]; k[j + 1] = k[j] }
    text[j + 1] = v; k[j + 1] = w
  }
  changed = (m != n)
  for (i = 1; i <= n && !changed; i++) if (raw[i] != text[i]) changed = 1
  if (changed) any = 1
  for (i = 1; i <= n; i++) print text[i]
}
{
  t = clean($0)
  if (!inside) {
    print
    if (t ~ /^<ItemGroup([ \t>]|$)/ && t !~ /\/>$/) { inside = 1; ok = 1; n = 0; m = 0; split("", seen) }
    next
  }
  if (t ~ /^<\/ItemGroup>/) { flush(); print; inside = 0; next }
  m++; raw[m] = $0
  if (t == "") next
  if (!single(t)) { ok = 0; next }
  if (t in seen) next
  seen[t] = 1
  n++; text[n] = $0; k[n] = key(t)
}
END { if (inside) for (i = 1; i <= m; i++) print raw[i]; if (!any) exit 3 }'

git diff --cached --name-only --diff-filter=ACMR -- '*.csproj' '*.vbproj' '*.fsproj' '*.props' '*.targets' |
  while IFS= read -r file; do
    tmp=$(mktemp) || exit 1
    git show ":$file" | awk "$sort_items" > "$tmp"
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
    echo "éléments triés : $file"
  done || exit 1

exit 0
