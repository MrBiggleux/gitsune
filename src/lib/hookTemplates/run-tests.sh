#!/bin/sh
# pre-push : lance les tests avant de pousser. Commande réglable par dépôt :
#   git config gitsune.testCommand "dotnet test --nologo"
# Sinon, d'après le projet : npm test, dotnet test (solution ou projet), cargo test.

cmd=$(git config --get gitsune.testCommand)
if [ -z "$cmd" ]; then
  if [ -f package.json ]; then cmd="npm test --silent"
  elif ls ./*.sln ./*.slnx ./*.csproj >/dev/null 2>&1; then cmd="dotnet test --nologo"
  elif [ -f Cargo.toml ]; then cmd="cargo test"
  else exit 0
  fi
fi
echo "Tests avant le push : $cmd"
if ! sh -c "$cmd"; then
  echo "Tests en échec : push annulé."
  exit 1
fi
exit 0
