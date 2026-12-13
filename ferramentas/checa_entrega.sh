#!/usr/bin/env bash
# Uso: checa_entrega.sh [--inicio] <pasta-do-worktree> <branch-base>   (só lê o repositório)
# --inicio: antes de o agente começar; não exige commit novo e confere o git config de autor.
set -u
inicio=0; [ "${1:-}" = --inicio ] && { inicio=1; shift; }
dir=$1; base=$2; erro=0
g() { git --no-optional-locks -C "$dir" "$@"; }
falha() { echo "BARRADO: $1"; erro=1; }
g rev-parse --verify --quiet "$base^{commit}" >/dev/null || { echo "BARRADO: base '$base' não existe"; exit 1; }
branch=$(g branch --show-current)
case $branch in main|master|"") falha "branch '$branch'";; esac
autor='Victor Lanzaro <233629982+victorlanzaro-product@users.noreply.github.com>'
if [ $inicio = 1 ]; then
  [ "$(g config user.name) <$(g config user.email)>" = "$autor" ] || falha "git config de autor não é o Victor"
else
  [ -n "$(g rev-list "$base..HEAD")" ] || falha "nenhum commit novo sobre $base"
fi
g log --format='%h|%an <%ae>|%cn <%ce>' "$base..HEAD" | while IFS='|' read -r h a c; do
  [ "$a" = "$autor" ] && [ "$c" = "$autor" ] || echo "BARRADO: autoria do commit $h"
done | grep . && erro=1
# Único coautor aceito: o OpenBot, com este texto exato (Victor reativou a coautoria em 13/12).
coautor='Co-authored-by: OpenBot <335604065+openbotgit[bot]@users.noreply.github.com>'
for h in $(g rev-list "$base..HEAD"); do
  g log -1 --format=%B "$h" | grep -i '^[[:space:]]*co-authored-by:' | while IFS= read -r linha; do
    [ "$linha" = "$coautor" ] || echo "BARRADO: coautor não permitido no commit $(g rev-parse --short "$h"): $linha"
  done
done | grep . && erro=1
g diff --check "$base...HEAD" >/dev/null || falha "git diff --check"
[ -z "$(g status --porcelain)" ] || falha "há arquivo não commitado"
[ $erro = 0 ] && echo "OK: $branch $(g rev-parse --short HEAD)"
exit $erro
