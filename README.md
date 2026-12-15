# Mirante Sabiá

Desktop local para coordenar um squad de agentes de IA. O Maestro planeja, o Dev implementa, o Reviewer revisa e **você** decide o que entra. O app abre na ADE, a mesa de trabalho do operador; o escritório "Lobinhos do Eixo" é a mesma informação em cena. Os dois só projetam o Event Log.

![ADE com a demo fictícia de 12 agentes](outputs/a1a-ade-demo12.png)

![Escritório Lobinhos do Eixo, demo fictícia](outputs/a1a-eixo-demo12.png)

Um mirante é o lugar alto de onde se vê tudo sem estar no meio de tudo — a posição do operador. O sabiá fica no parapeito olhando. Sem acento, `sabia` é o pretérito de saber: o log guarda o que aconteceu e responde por cada decisão.

## Como rodar (missão real)

O squad só roda no **Electron**. Configure o provider desejado em Configurações e declare um perfil pessoal para o workspace; Codex CLI e Claude Code precisam estar instalados e autenticados.

```bash
npm run setup
npm run dev
```

`npm run setup` instala sem rodar scripts de pacotes (`npm ci --ignore-scripts`), baixa o Electron (`node node_modules/electron/install.js`) e compila o `node-pty` para a versão do Electron (`npm run rebuild:pty`, node-gyp 11 com headers do Electron). Precisa de make, g++ e Python 3. Use esse comando em vez de `npm install`/`npm ci` direto: nesses comandos o `node-pty` é compilado para o Node do sistema, e o node-gyp do Debian falha com `cannot find -lnode`. Depois de trocar a versão do Electron, rode `npm run rebuild:pty`. O terminal real é testado dentro do Electron com `npm run test:pty`.

1. Complete o Welcome (autonomia: o squad segue sozinho ou pede sua aprovação).
2. Em **Configurações**, confira os providers registrados (Disponível / Não encontrado / Sem login) e declare o perfil pessoal do provider escolhido.
3. Escolha um workspace (pasta absoluta). Sem isso o Maestro não planeja e o Dev não escreve.
4. Crie a primeira missão (**Planejar missão** ou **Nova tarefa**). O bootstrap não cria tarefa de exemplo.
5. Se a autonomia for “pedir aprovação”, clique **Executar Dev**.
6. O Reviewer corre sozinho. O gate humano aparece no posto de comando.

A UI só pede. O processo principal persiste o Event Bus em SQLite, escolhe o provider configurado por agente no próximo dispatch e aplica o plano. Execuções antigas preservam o provider registrado no início.

![Primeira jornada no Welcome](outputs/welcome-natural.png)

## Demo e uso

O preview abaixo é a forma mais rápida de conhecer as telas sem autenticar
providers. `?demo=6` e `?demo=12` exibem estados fictícios; não executam CLIs,
não selecionam workspace e não gravam missões. `?demo=12` abre na ADE. As imagens acima
mostram a ADE e o escritório com a demo de 12 agentes; a do Welcome registra a primeira
etapa da jornada. Para gerar de novo: `npm run dev:web` e, em outro terminal,
`xvfb-run -a npx electron scripts/capture-ade.cjs`.

## Preview no navegador

```bash
npm run dev:web
```

`npm run dev:web` e `?demo=6` / `?demo=12` mostram demonstrações fictícias com runtimes mistos. **Não disparam CLI**, não escolhem workspace e não persistem missão.

## O que o operador vê

| Tela | Função |
| --- | --- |
| ADE (tela inicial) | Três colunas e uma barra. Esquerda: projetos e agentes, quem precisa de você primeiro. Centro: sessão do agente, com o motivo e a ação de "Precisa de você", atividade e mensagens. Direita: tarefas em Ideias / Em curso / Revisão / Entregue, posto de comando e tarefa em foco. Barra: "Uso" por provider |
| Escritório | "Ver no escritório": cena Lobinhos do Eixo com a mesma seleção. Clicar num agente abre a sessão dele na ADE; "Voltar" ou Esc volta para onde você estava |
| Atividade | Trilha de eventos persistidos |
| Configurações | Workspace, providers registrados e disponibilidade, perfis pessoais por provider, governança e auditoria exportável |

**Atalhos.** Setas para cima e para baixo trocam de agente na ADE. `F8` ou o botão **Próximo pedido · F8** percorre os pedidos humanos pendentes; só navega e nunca aprova ou executa uma ação pelo operador. As laterais recolhem. Hashes antigos continuam válidos: `#/canvas` abre a ADE e `#/office` abre o escritório.

**Precisa de você** conta agentes únicos pela projeção replayável do Event Log e abre a fila da espera mais antiga. Cada mesa mostra um estado legível e o tempo desde a atividade; execução sem atividade ou mensagem por mais de dois minutos aparece como “sem sinal do provider”. A lista de agentes da ADE é o equivalente acessível da cena. `?demo=12` é uma fixture fictícia abrangendo os motivos de atenção; demos não disparam CLI.

**Revisar tarefa** abre a execução de implementação registrada, com agente/provider, atividade e diff salvo quando disponível, e distingue diff ausente ou parcial. **Aprovar** registra sua decisão sem alterar o Git. **Integrar** é uma ação separada: mostra origem e destino, pede confirmação e aplica o commit na branch local, sem push.

## Arquitetura (resumo)

```text
ADE / Escritório (projeções)  →  Main (orquestra)  →  Runtime escolhido
             ↑                         ↓                 ├─ Codex CLI
             └────── Event Log SQLite ←──────────────────└─ Claude Code
Event Log = fonte de verdade; o escritório pixel não mantém estado próprio.
```

Runtimes registrados nesta fatia: **Codex CLI** e **Claude Code**. O operador escolhe provider e modelo por agente no Inspector. Cada execução exige perfil pessoal declarado para aquele provider; indisponibilidade ou falta de login bloqueia a execução sem troca silenciosa. A presença do CLI não prova que a conta seja pessoal. Segredos não entram no `RunSpec` nem no Event Log; evidências passam por redação.

## Documentação

- [SPEC.md](SPEC.md) — jornada e entidades
- [ARCHITECTURE.md](ARCHITECTURE.md) — camadas e invariantes
- [EVENTS.md](EVENTS.md) — catálogo do Event Bus
- [PRODUCT_ROADMAP.md](PRODUCT_ROADMAP.md) — direção do produto
- [SECURITY.md](SECURITY.md) — como reportar vulnerabilidades e isolamento do terminal

## Licença

O código e a documentação deste repositório usam a licença MIT, disponível em
[LICENSE](LICENSE).

Os ícones `src/brand/guara-*.png` são de autoria de Victor Lanzaro e seguem a
mesma licença.
