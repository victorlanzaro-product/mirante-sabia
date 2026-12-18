#!/usr/bin/env bash
# Escreve a revisão do PR na saída padrão. Variáveis: BASE, HEAD, TITULO, DESCRICAO.
set -euo pipefail
LIMITE=400000   # bytes de diff enviados à IA
MODELO=${MODELO:-sonnet}
pasta=$(cd "$(dirname "$0")" && pwd)
tmp=$(mktemp -d); trap 'rm -rf "$tmp"' EXIT

git diff --no-ext-diff --no-textconv -U25 "$BASE...$HEAD" -- . ':(exclude)package-lock.json' > "$tmp/diff"
tamanho=$(wc -c < "$tmp/diff")
{
  printf '<titulo>\n%s\n</titulo>\n<descricao>\n%s\n</descricao>\n<arquivos>\n' "${TITULO:-}" "${DESCRICAO:-}"
  git diff --stat=200 "$BASE...$HEAD"
  printf '</arquivos>\n<diff>\n'
  head -c "$LIMITE" "$tmp/diff" | iconv -c -f UTF-8 -t UTF-8 || true
  printf '\n</diff>\n'
  if [ "$tamanho" -gt "$LIMITE" ]; then
    echo 'O diff foi cortado pelo tamanho. Revise o que recebeu; o aviso de corte já é publicado à parte.'
  fi
} > "$tmp/entrada"

# Pasta vazia e sem configurações: nada que venha no PR muda o comportamento da IA.
mkdir "$tmp/vazia"; cd "$tmp/vazia"
claude -p --model "$MODELO" --tools "" --strict-mcp-config --setting-sources "" \
  --no-session-persistence --system-prompt "$(cat "$pasta/instrucoes.md")" \
  < "$tmp/entrada" > "$tmp/saida" || { cat "$tmp/saida" >&2; exit 1; }
grep -q '[^[:space:]]' "$tmp/saida" || { echo "A IA não devolveu texto." >&2; exit 1; }
cat "$tmp/saida"
if [ "$tamanho" -gt "$LIMITE" ]; then
  printf '\n> O diff passou do limite: li só os primeiros %s KB de %s KB.\n' $((LIMITE / 1000)) $((tamanho / 1000))
fi
