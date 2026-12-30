# Mirante Sabiá

App desktop local para coordenar um squad de agentes de IA no seu repositório. O Mirante planeja, o Dev implementa, o Reviewer revisa (opcional — no Modo Rápido você pode pular essa etapa) e **você** decide o que entra. Os agentes rodam pelas ferramentas de IA instaladas na sua máquina (Codex CLI, Claude Code e Cursor CLI para leitura/revisão) **ou** diretamente via **API Key compatível com OpenAI** sem precisar instalar CLIs no terminal.

![Tela Trabalho com conversa do agente e dados fictícios](outputs/03-trabalho-conversa-com-agente.png)

![Escritório do Cerrado com o mesmo squad fictício](outputs/04-escritorio-agentes.png)

Um mirante é o lugar alto de onde se vê tudo sem estar no meio de tudo: a posição do operador. O sabiá fica no parapeito olhando. Sem acento, `sabia` é o pretérito de saber: o app registra o que aconteceu e quem decidiu.

> Projeto em desenvolvimento (v0.1.0). Você pode rodar a partir do código ou gerar um instalador `.dmg` para macOS Apple Silicon com `npm run dist:mac` (veja [docs/instalar-no-mac.md](docs/instalar-no-mac.md)); lançamentos publicados ficam em [Releases](https://github.com/victorlanzaro-product/mirante-sabia/releases).

## Ver a demonstração

O jeito mais rápido de conhecer o app é pela [demonstração online no GitHub Pages](https://victorlanzaro-product.github.io/mirante-sabia/): abre no navegador com um clique, sem login, no squad fictício `ipe`. Os dados são fictícios — a demonstração não executa agentes, não abre pastas e não grava nada. `?demo=6` e `?demo=12` mostram outros squads.

Para rodar a demonstração localmente (precisa de Node.js 22.12 ou mais novo, sem login em nenhum provider):

```bash
git clone https://github.com/victorlanzaro-product/mirante-sabia.git
cd mirante-sabia
npm ci --ignore-scripts
npm run dev:web
```

Abra <http://localhost:5174/?demo=ipe> (`?demo=6` e `?demo=12` mostram os outros squads).

## Baixar e instalar (1 clique)

O Mac com Apple Silicon é a plataforma principal. Os instaladores prontos ficam em [GitHub Releases](https://github.com/victorlanzaro-product/mirante-sabia/releases):

- **macOS Apple Silicon (M1/M2/M3/M4):** arquivo `.dmg` com `arm64`
- **Windows (64-bit):** instalador `.exe`

### Primeira abertura no Mac

1. Abra o `.dmg` e arraste o Mirante Sabia para Aplicativos.
2. Dê dois cliques nele. O macOS vai avisar que não pode verificar o app. Isso é esperado, porque o Mirante ainda não tem a assinatura paga da Apple. Feche o aviso.
3. Vá em Ajustes do Sistema > Privacidade e Segurança e role até Segurança.
4. Clique em "Abrir Mesmo Assim". O botão fica disponível por cerca de 1 hora depois do passo 2.
5. Quando o aviso aparecer de novo, clique em "Abrir" e digite sua senha se o Mac pedir.
6. Nas próximas vezes, é só abrir normalmente.

Se o botão não aparecer, tente abrir de novo.

Guia completo, inclusive o comando de último recurso: [docs/instalar-no-mac.md](docs/instalar-no-mac.md).

### Primeira abertura no Windows

1. Abra o `.exe`.
2. Em "O Windows protegeu o computador", clique em "Mais informações".
3. Confira se o arquivo veio das Releases do Mirante Sabiá e clique em "Executar assim mesmo".
4. Siga o instalador.

Guia completo: [docs/instalar-no-windows.md](docs/instalar-no-windows.md).

![Primeiro uso: conectar uma ferramenta de IA, com dados fictícios](outputs/01-primeiro-uso-conectar-ia.png)

### Problemas conhecidos

- No Windows o terminal embutido não funciona. Use o modo conversa. Essa é uma limitação conhecida desta versão.
- A chave de API pode ser gravada sem criptografia quando a criptografia do sistema não está disponível.

Para conectar uma IA sem abrir o terminal, vá em **Configurações → Ferramentas → API Key direta** e informe sua chave compatível com OpenAI (OpenAI, OpenRouter, Ollama local etc.). Quando a criptografia do sistema está disponível, a chave fica cifrada no cofre local, fora do Event Log.

## Modo Web local (navegador)

O mesmo app também pode expor a interface no navegador em loopback (`127.0.0.1`) protegido por token aleatório de sessão:

```bash
MIRANTE_WEB_SERVER=1 npm run dev
```

O processo principal imprime a URL pronta com `?token=...` no console; ao abrir no navegador, o token é salvo na `sessionStorage` e removido da barra de endereços.

## Rodar a partir do código

No **macOS Apple Silicon**, você pode gerar um instalador `.dmg` localmente com `npm run dist:mac`, seguindo [docs/instalar-no-mac.md](docs/instalar-no-mac.md) (lançamentos publicados ficam em [Releases](https://github.com/victorlanzaro-product/mirante-sabia/releases)).

Para rodar a partir do código, você precisa de:

- Um destes sistemas:

  | Sistema | Situação |
  | --- | --- |
  | macOS | Testado em Apple Silicon |
  | Linux | Testado em Debian 12 arm64, em contêiner com tela virtual (xvfb). Outras distribuições e x64 ainda não foram testados |
  | Windows | Ainda não foi testado. O terminal embutido ainda não tem suporte |

- Node.js 22.12 ou mais novo e Git.
- make, um compilador C++ e Python 3, para compilar o terminal embutido.
- No Linux, também o `pgrep` (pacote `procps`), que o terminal usa para encerrar processos, e as bibliotecas gráficas do Electron. No Debian 12: `libgtk-3-0 libnss3 libasound2 libgbm1 libxss1 libxtst6`.
- Uma ferramenta de IA compatível, instalada e com login feito. Hoje: [Codex CLI](https://github.com/openai/codex) (`codex login`) ou [Claude Code](https://code.claude.com/docs) (`claude auth login`) para todos os papéis (inclusive Dev), e [Cursor CLI](https://cursor.com/blog/cli) (`agent login`) apenas para conversa, leitura e revisão (bloqueado como Dev — quem instalar só o Cursor precisa de Codex CLI ou Claude Code para implementar tarefas).

```bash
npm run setup
npm run dev
```

Use `npm run setup` em vez de `npm install`: ele baixa o Electron e compila o `node-pty` para a versão certa. Se trocar a versão do Electron, rode `npm run rebuild:pty`.

### Primeira tarefa

1. Escolha como o Mirante deve agir: sempre pedir sua aprovação ou executar sozinho. Dá para mudar depois.
2. Clique no ícone de pasta no topo ou em **+ Abrir projeto** para abrir a raiz de um repositório Git (ou clonar um repositório). O app não executa `git init`.
3. Em **Configurações**, confira se a ferramenta aparece como "Pronto" e declare o perfil pessoal dela.
4. Se quiser, salve um comando de verificação, como `npm test`. O Dev poderá rodá-lo sem perguntar, e o próprio app roda o comando na cópia do Dev antes do Reviewer. Se o teste falhar, o Dev recebe a saída e tenta uma vez de novo; se falhar outra vez, a tarefa para e aparece em **Esperando você**. O app roda esse comando com as suas permissões, fora do isolamento do agente, e ele executa código escrito pelo agente.
5. Descreva o resultado que você quer na **Sessão do Mirante** e revise o plano proposto.
6. Quando a entrega passar pelo Reviewer, ela aparece em **Esperando você**.

O Dev trabalha em uma cópia separada (Git worktree) que parte do último commit. Alterações sem commit não entram nessa cópia.

### Aprovar e integrar

São duas decisões separadas, e as duas são suas, mesmo quando o Mirante executa sozinho:

- **Aprovar e integrar em `main`** (ou na branch em que o projeto está) registra sua decisão e aplica o commit com `cherry-pick`, sem fazer push. A tela mostra o projeto e a branch antes do clique. **Só aprovar** registra a decisão e não mexe no Git. **Pedir ajustes** devolve a tarefa com o motivo.
- Se você só aprovou, **Integrar em `main`** fica disponível depois. Se houver alterações locais sem commit, a integração não começa; se houver conflito, o app tenta desfazer e avisa o resultado.
- **Abrir PR** mostra base, branch e resumo e, somente após sua confirmação, faz `git push` da branch para o remoto e cria o pull request no GitHub (via `gh`).

## O que tem na tela

| Área | Para que serve |
| --- | --- |
| **Trabalho** | Arquivos alterados e agentes à esquerda; conversa, terminal e código do agente no centro; pedidos, quadro e Mirante à direita |
| **Escritório** | O mesmo squad em pixel art. A pose de cada bicho mostra o estado do agente; clicar em um agente que espera você abre um cartão de detalhe, e nos demais abre a sessão dele |
| **Atividade** | Histórico dos eventos registrados |
| **Configurações** | Ferramentas, perfis, papéis do squad, verificação, regras de autonomia e auditoria |

`F8` leva ao próximo pedido que espera por você; só navega, nunca aprova. As setas para cima e para baixo trocam de agente na lista, e `Esc` sai do Escritório.

## Como funciona

```text
Interface (React)  →  processo principal (Electron)  →  adaptador  →  ferramenta de IA
        ↑                          ↓
        └───────────  registro de eventos (SQLite local)
```

A interface só envia pedidos e mostra o que está no registro de eventos. O processo principal executa os agentes, aplica as regras e grava cada passo.

- Cada ferramenta entra por um adaptador em `src/runtimes`. Hoje existem quatro: Codex CLI e Claude Code (todos os papéis), Cursor CLI (somente conversa, leitura e revisão — bloqueado como Dev) e `openai-compatible` (via API Key direta, sem exigir CLI); novos providers entram pelo mesmo caminho.
- Provider e modelo são escolhidos por agente. Se a ferramenta faltar ou estiver sem login, a execução para; o app não troca de provider por conta própria.
- O perfil é uma declaração sua. O app não tem como provar que a conta é pessoal.
- O registro fica na sua máquina, e o app remove segredos em formatos conhecidos antes de gravar evidências. O conteúdo que os agentes leem é enviado ao provider que você escolheu.

## Desenvolvimento

```bash
npm test            # testes
npm run typecheck   # tipos
npm run test:pty    # terminal real, dentro do Electron
npm run build       # build do app
```

| Pasta | Conteúdo |
| --- | --- |
| `src/core` | Eventos, projeções e máquinas de estado |
| `src/main` | Orquestração, Git, políticas e terminal |
| `src/runtimes` | Adaptadores das ferramentas de IA |
| `src/renderer` | Interface e arte |
| `tests` | Testes |

Encontrou um problema ou tem uma ideia? [Abra uma issue](https://github.com/victorlanzaro-product/mirante-sabia/issues/new/choose). Para contribuir com código, leia o [CONTRIBUTING.md](CONTRIBUTING.md); a participação segue o [código de conduta](CODE_OF_CONDUCT.md). O [AGENTS.md](AGENTS.md) tem as regras para os agentes de IA que trabalham no repositório.

## Segurança

Não abra issue pública para vulnerabilidades. [SECURITY.md](SECURITY.md) explica como reportar e como o terminal é isolado.

## Licença

Código e documentação sob a licença [MIT](LICENSE). A logo em `src/brand/sabia.png` e os ícones derivados de 16, 32, 64 e 512 px seguem a mesma licença.
