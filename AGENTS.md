# Regras fixas do repositório

- Commits como Victor Lanzaro <233629982+victorlanzaro-product@users.noreply.github.com> (autor e committer). Nenhum trailer `Co-authored-by` é permitido; `ferramentas/checa_entrega.sh` bloqueia qualquer coautor.
- Fazer commits pequenos e significativos.
- Nunca commitar em `main`, fazer merge, force-push ou deploy.
- Nunca incluir segredos ou dados de empregadores.
- Fixtures devem ser fictícias e identificadas como tais.
- Comandos de verificação: `npm test`, `npm run typecheck` e `git diff --check`.
