# Regras fixas do repositório

- Commits como Victor Lanzaro <233629982+victorlanzaro-product@users.noreply.github.com> (autor e committer). O único trailer Co-authored-by permitido é este, literal: `Co-authored-by: OpenBot <335604065+openbotgit[bot]@users.noreply.github.com>`. Qualquer outro coautor é proibido; `ferramentas/checa_entrega.sh` confere.
- Fazer commits pequenos e significativos.
- Nunca commitar em `main`, fazer merge, force-push ou deploy.
- Nunca incluir segredos ou dados de empregadores.
- Fixtures devem ser fictícias e identificadas como tais.
- Comandos de verificação: `npm test`, `npm run typecheck` e `git diff --check`.
