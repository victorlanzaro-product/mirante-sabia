#!/usr/bin/env bash
# Escreve a revisão do PR na saída padrão. Variáveis: BASE, HEAD, TITULO, DESCRICAO, OPENAI_API_KEY.
set -euo pipefail
LIMITE=400000   # bytes de diff enviados à IA
MODELO=${MODELO:-gpt-6-luna}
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

# A IA só recebe texto e devolve texto: sem ferramentas e sem acesso ao repositório.
jq -n --arg modelo "$MODELO" --rawfile instrucoes "$pasta/instrucoes.md" --rawfile entrada "$tmp/entrada" \
  '{model: $modelo, instructions: $instrucoes, input: $entrada, reasoning: {effort: "medium"}, max_output_tokens: 25000, store: false}' \
  > "$tmp/pedido.json"
# A chave vai por arquivo de configuração na entrada padrão, para não aparecer na lista de processos.
codigo=$(printf 'header = "Authorization: Bearer %s"\n' "$OPENAI_API_KEY" | curl -sS --config - \
  --max-time 600 -H 'Content-Type: application/json' --data-binary @"$tmp/pedido.json" \
  -o "$tmp/resposta.json" -w '%{http_code}' "${OPENAI_URL:-https://api.openai.com/v1/responses}")
if [ "$codigo" != 200 ]; then
  # Só o código do erro: a mensagem da OpenAI pode trazer parte da chave, e este log é público.
  echo "A OpenAI respondeu $codigo: $(jq -r '.error.code // .error.type // "sem detalhe"' "$tmp/resposta.json" 2>/dev/null)" >&2
  exit 1
fi
# Aparece no log do Actions, para acompanhar o custo.
jq -r '"Uso: \(.model), \(.usage.input_tokens) tokens de entrada, \(.usage.output_tokens) de saída"' "$tmp/resposta.json" >&2
situacao=$(jq -r '.status' "$tmp/resposta.json")
if [ "$situacao" != completed ]; then
  echo "A revisão não terminou: $situacao ($(jq -r '.incomplete_details.reason // .error.code // "sem detalhe"' "$tmp/resposta.json"))" >&2
  exit 1
fi
jq -r '[.output[] | select(.type == "message") | .content[] | select(.type == "output_text") | .text] | join("\n")' \
  "$tmp/resposta.json" > "$tmp/saida"
grep -q '[^[:space:]]' "$tmp/saida" || { echo "A IA não devolveu texto." >&2; exit 1; }
cat "$tmp/saida"
if [ "$tamanho" -gt "$LIMITE" ]; then
  printf '\n> O diff passou do limite: li só os primeiros %s KB de %s KB.\n' $((LIMITE / 1000)) $((tamanho / 1000))
fi
