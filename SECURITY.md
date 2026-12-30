# Segurança — Mirante Sabiá

## Como reportar uma vulnerabilidade

Não abra issue pública. Use o [canal privado do GitHub](https://github.com/victorlanzaro-product/mirante-sabia/security/advisories/new) e descreva o problema, como reproduzir e o impacto. Não inclua segredos reais.

## API Key direta

A chave de API compatível com OpenAI fica só no processo principal, fora do Event Log. Em disco, ela é gravada cifrada com o `safeStorage` do Electron (cofre do sistema). O app nunca grava a chave em texto puro. Se o cofre não estiver disponível, a chave vale só na sessão atual, a interface avisa e pede confirmação, e qualquer cópia antiga em texto puro é apagada do disco. Na abertura, um arquivo legado em texto puro é recifrado quando o cofre está disponível.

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

## Suspensão do app

Enquanto um agente trabalha, o app só pede ao sistema para não suspender o processo; a tela ainda pode apagar.

## Teste do projeto rodado pelo app

Quando há um comando de verificação salvo, o Mirante o executa sozinho na worktree isolada do Dev, depois da entrega e antes do Reviewer. Esse comando roda com as permissões da pessoa que abriu o app, fora do isolamento do agente, e executa código escrito pelo agente (por exemplo, o que `npm test` carrega). Por isso:

- só um comando simples, sem encadear, redirecionar ou usar curinga, é aceito, e o app o roda sem shell;
- variáveis de ambiente com nome de segredo (token, senha, chave, chave de acesso, URL de banco, cookie, agente SSH) e as que guardam uma URL com usuário e senha não são repassadas ao comando;
- o teste roda com a conta da pessoa: arquivos dela (chaves SSH, credenciais de nuvem) continuam legíveis pelo código que o agente escreveu, porque filtrar o ambiente não isola o disco;
- há tempo limite (o do projeto) e o grupo de processos é encerrado ao fim, ao parar ou ao fechar o app;
- depois do teste a worktree volta ao commit entregue e perde só os arquivos novos que o teste criou (arquivos ignorados pelo Git e os que já existiam ficam); a pasta do projeto da pessoa nunca é tocada;
- a saída gravada como evidência passa pela redação de segredos, mas confira o comando antes de salvá-lo em projetos que você não escreveu.

## Permissões do Claude Code

O app recebe pedidos de escrita em um servidor HTTP restrito a 127.0.0.1, em porta aleatória. Cada execução recebe um token aleatório de 32 bytes pelo ambiente do processo. O token perde a validade ao encerrar a execução. “Sempre neste projeto” guarda apenas o comando Bash exato, sem interpretar curingas, e pode ser removido em Configurações. O mesmo texto pode executar scripts diferentes se os arquivos do projeto mudarem.

## Pastas de trabalho

A limpeza automática remove apenas worktrees de execução registradas no projeto e dentro da raiz gerenciada pelo app quando a entrega foi integrada, não há arquivos não salvos, o `HEAD` ainda é o commit entregue e nenhuma sessão, execução ou aprovação pendente da tarefa está ativa. O link de `node_modules` e as cópias de `.worktreeinclude` feitas pelo Mirante ficam fora da contagem; a remoção manual pede confirmação e guarda o `HEAD` em uma referência Git antes de apagar a pasta.
