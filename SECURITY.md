# Segurança — Mirante Sabiá

## Como reportar uma vulnerabilidade

Não abra issue pública. Use o [canal privado do GitHub](https://github.com/victorlanzaro-product/mirante-sabia/security/advisories/new) e descreva o problema, como reproduzir e o impacto. Não inclua segredos reais.

## Terminal por worktree (A1b-1)

Modelo de isolamento do terminal embutido:

1. **O processo vive só no Main.** O renderer não tem `require` nem `process`; fala com o terminal só por `window.mirante.terminal` (preload).
2. **O renderer não escolhe comando, argumentos nem pasta.** O pedido de abrir aceita só `{ worktreeId }`. O Main confere o id contra a lista de worktrees do projeto que ele mesmo montou; caminho cru, `../` e campos extras são recusados com erro legível.
3. **Ambiente mínimo.** Só `PATH`, `HOME`, `LANG`, `TERM`, `SHELL` e `USER` passam do app para o shell. Nenhuma outra variável (chaves, tokens) vaza.
4. **O app nunca escreve no terminal.** Só entrada marcada como tecla ou colar do usuário chega ao processo. Comandos dos agentes seguem pelos adapters e aparecem na atividade.
5. **Sem conteúdo no Event Log.** O log guarda só abertura e fechamento. O que passa na tela pode conter segredos e fica só na memória da sessão.
6. **Sem órfãos.** Fechar a aba encerra o grupo e todos os processos da sessão do shell, inclusive jobs em segundo plano (SIGTERM, depois SIGKILL). Fechar o app manda SIGKILL a toda sessão viva; se o Main cair, o hangup do PTY encerra o shell e os jobs. Ao abrir o app, nenhuma sessão é recriada; `terminal.opened` sem `closed` é registrado como `app_crashed`.
7. **Shell que não inicia** (ausente ou sem permissão) vira erro legível no IPC; não derruba o Main.
8. **Tela do terminal (A1b-2).** O xterm só repassa o que o usuário digita ou cola; o controlador descarta entrada antes de a sessão abrir e nunca gera bytes sozinho. A saída de uma sessão só chega ao terminal do mesmo worktree (assinatura filtrada por `sessionId`). Copiar/colar usa a área de transferência só por atalho do usuário.

Dependência nativa: `node-pty` precisa ser recompilado para cada versão do Electron (`npm run rebuild:pty`).
