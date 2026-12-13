# Segurança — Mirante Sabiá

## Terminal por worktree (A1b-1)

Modelo de isolamento do terminal embutido:

1. **O processo vive só no Main.** O renderer não tem `require` nem `process`; fala com o terminal só por `window.mirante.terminal` (preload).
2. **O renderer não escolhe comando, argumentos nem pasta.** O pedido de abrir aceita só `{ worktreeId }`. O Main confere o id contra a lista de worktrees do projeto que ele mesmo montou; caminho cru, `../` e campos extras são recusados com erro legível.
3. **Ambiente mínimo.** Só `PATH`, `HOME`, `LANG`, `TERM`, `SHELL` e `USER` passam do app para o shell. Nenhuma outra variável (chaves, tokens) vaza.
4. **O app nunca escreve no terminal.** Só entrada marcada como tecla ou colar do usuário chega ao processo. Comandos dos agentes seguem pelos adapters e aparecem na atividade.
5. **Sem conteúdo no Event Log.** O log guarda só abertura e fechamento. O que passa na tela pode conter segredos e fica só na memória da sessão.
6. **Sem órfãos.** Fechar a aba encerra o grupo de processos (SIGTERM, depois SIGKILL). Fechar o app manda SIGKILL a todo grupo vivo. Ao abrir o app, nenhuma sessão é recriada; `terminal.opened` sem `closed` é lido como encerrado.

Limitação atual: sem PTY (`node-pty` não compila neste servidor). O shell roda por `child_process`, sem redimensionamento real nem modo interativo completo.
