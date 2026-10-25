#!/bin/sh
# pre-push : refuse de pousser directement sur les branches protégées (main, master par
# défaut) : passez par une pull request. Liste réglable :
#   git config gitsune.protectedPushBranches "main develop release"

branches=$(git config --get gitsune.protectedPushBranches)
[ -n "$branches" ] || branches="main master"
zero=0000000000000000000000000000000000000000
while read -r _local_ref local_sha remote_ref _remote_sha; do
  [ -n "$remote_ref" ] || continue
  for branch in $branches; do
    if [ "$remote_ref" = "refs/heads/$branch" ]; then
      if [ "$local_sha" = "$zero" ]; then
        echo "Suppression de la branche protégée « $branch » refusée."
      else
        echo "Push direct sur « $branch » refusé : passez par une pull request."
      fi
      exit 1
    fi
  done
done
exit 0
