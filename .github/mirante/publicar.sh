#!/usr/bin/env bash
# Publica a revisão no PR, ou atualiza a que já existe. Variáveis: GH_TOKEN, REPO, PR, HEAD.
set -euo pipefail
marca='<!-- mirante-sabia:revisao -->'
corpo=$(mktemp); trap 'rm -f "$corpo"' EXIT
{
  printf '%s\n## Mirante Sabiá\n\n' "$marca"
  head -c 60000 "$1" | iconv -c -f UTF-8 -t UTF-8 || true
  printf '\n\n---\n<sub>Revisão automática por IA do commit %s. Pode errar; a decisão é sua.</sub>\n' "${HEAD:0:7}"
} > "$corpo"

id=$(gh api --paginate "repos/$REPO/issues/$PR/comments?per_page=100" \
  --jq ".[] | select(.user.login == \"mirante-sabia[bot]\" and (.body | startswith(\"$marca\"))) | .id" | sed -n 1p)
if [ -n "$id" ]; then
  gh api -X PATCH "repos/$REPO/issues/comments/$id" -F body=@"$corpo" --jq .html_url
else
  gh api -X POST "repos/$REPO/issues/$PR/comments" -F body=@"$corpo" --jq .html_url
fi
