# Mirante Sabiá

App desktop local para coordenar um squad de agentes de IA no seu repositório. O Mirante planeja, o Dev implementa, o Reviewer revisa (opcional — no Modo Rápido você pode pular essa etapa) e **você** decide o que entra. Os agentes rodam pelas ferramentas de IA instaladas na sua máquina (Codex CLI, Claude Code e Cursor CLI para leitura/revisão) **ou** diretamente via **API Key compatível com OpenAI** sem precisar instalar CLIs no terminal.

> Atenção: na versão atual, o onboarding e o preparo do projeto ainda exigem uma CLI de IA instalada. O uso só com API Key depende da correção da [issue #184](https://github.com/victorlanzaro-product/mirante-sabia/issues/184).

![Tela Trabalho com um squad fictício de 12 agentes](outputs/trabalho.png)

![Escritório do Cerrado com o mesmo squad fictício](outputs/escritorio.png)

Um mirante é o lugar alto de onde se vê tudo sem estar no meio de tudo: a posição do operador. O sabiá fica no parapeito olhando. Sem acento, `sabia` é o pretérito de saber: o app registra o que aconteceu e quem decidiu.

> Projeto em desenvolvimento (v0.1.0), com versões para macOS e Windows. Você pode baixar o instalador em [Releases](https://github.com/victorlanzaro-product/mirante-sabia/releases), rodar a partir do código ou gerar seu próprio instalador. Veja os guias para [Mac](docs/instalar-no-mac.md) e [Windows](docs/instalar-no-windows.md).

## Ver a demonstração

O jeito mais rápido de conhecer o app é pela [demonstração online no GitHub Pages](https://victorlanzaro-product.github.io/mirante-sabia/): abre no navegador com um clique, sem login, no squad fictício `ipe`. Os dados são fictícios — a demonstração não executa agentes, não abre pastas e não grava nada. `?demo=6` e `?demo=12` mostram outros squads.

Para rodar a demonstração localmente (precisa de Node.js 22.22.2 ou mais novo na linha 22, 24.15 ou mais novo na linha 24, ou 26 em diante, e não exige login em nenhum provider):

```bash
git clone https://github.com/victorlanzaro-product/mirante-sabia.git
cd mirante-sabia
npm ci --ignore-scripts
npm run dev:web
```

Abra <http://localhost:5174/?demo=ipe> (`?demo=6` e `?demo=12` mostram os outros squads).

## Baixar e instalar (1 clique)

A v0.1 é feita para macOS e Windows. Os instaladores prontos ficam em [GitHub Releases](https://github.com/victorlanzaro-product/mirante-sabia/releases). Se ainda não houver uma versão publicada, gere o instalador pelo [guia do Mac](docs/instalar-no-mac.md) ou pelo [guia do Windows](docs/instalar-no-windows.md):

- **macOS Apple Silicon (M1 ou mais novo):** arquivo `.dmg` com `arm64`, para macOS 13 ou mais novo
- **Windows (64-bit, x64):** instalador `.exe`. O terminal embutido é uma limitação conhecida da v0.1 no Windows; use o modo conversa.

Guias completos: [instalar no Mac](docs/instalar-no-mac.md) e [instalar no Windows](docs/instalar-no-windows.md).

**Primeira abertura (sem assinatura de desenvolvedor):**
- **macOS:** o arquivo se chama `Mirante Sabia.app`, sem acento. Arraste o **Mirante Sabia** para *Aplicativos*, tente abrir e, se o macOS bloquear, abra *Ajustes do Sistema → Privacidade e Segurança*, vá até *Segurança* e clique em **Abrir**. No diálogo, clique em **Abrir Mesmo Assim**, digite a senha do Mac e clique em **OK** (guia completo em [docs/instalar-no-mac.md](docs/instalar-no-mac.md)). O app tem apenas assinatura ad-hoc e não é notarizado pela Apple.
- **Windows:** se aparecer o aviso do SmartScreen, clique em **Mais informações** e depois em **Executar assim mesmo**.

Só permita a abertura de arquivos baixados da [release oficial](https://github.com/victorlanzaro-product/mirante-sabia/releases) ou gerados por você.

## Conectar uma IA

Instale o [Git](https://git-scm.com/) e escolha uma das duas formas de conectar uma IA. Quem usa o app instalado não precisa instalar o Node.js para o Mirante; ele só é necessário para rodar a partir do código ou gerar instaladores, ou se a CLI de IA escolhida depender dele.

| Opção | Quando usar |
| --- | --- |
| **CLI de IA** | Use se você já tem [Codex CLI](https://github.com/openai/codex), [Claude Code](https://code.claude.com/docs) ou [Cursor CLI](https://cursor.com/blog/cli) instalado e quer aproveitar o login dessa ferramenta. |
| **API Key** | Use se você não quer instalar uma CLI de IA e prefere conectar diretamente uma API compatível com OpenAI (OpenAI, OpenRouter, Ollama local etc.). |

> Atenção: na versão atual, o onboarding e o preparo do projeto ainda exigem uma CLI de IA instalada. O uso só com API Key depende da correção da [issue #184](https://github.com/victorlanzaro-product/mirante-sabia/issues/184).

### CLI de IA

Instale a ferramenta, entre no terminal pela raiz do projeto e faça login:

- Claude Code: `claude auth login`; confirme com `claude auth status`.
- Codex: `codex login`; confirme com `codex login status`.
- Cursor CLI: `agent login`; confirme com `agent status`.

Depois, abra **Configurações → Ferramentas locais**, clique em **Verificar novamente** e confira se a ferramenta aparece como "Pronto".

Claude Code e Codex atendem a todos os papéis. O Cursor CLI atua somente em conversa, leitura e revisão, e **não pode ser Dev**: para implementar tarefas, use Claude Code, Codex ou uma API Key.

Para instalar o Cursor CLI:

- No Mac, no Terminal: `curl -fsSL https://x.ai/cli/unified/install.sh | bash`. O instalador coloca o comando `agent` em `~/.grok/bin`.
- No Windows, no PowerShell: `irm https://x.ai/cli/unified/install.ps1 | iex`. O instalador coloca o comando `agent` em `%USERPROFILE%\.grok\bin` e adiciona essa pasta ao `PATH`.

Depois, abra um terminal novo.

### API Key

1. Abra **Configurações → Ferramentas locais → API Key direta (sem terminal)**.
2. Confira o **Endereço da API (Base URL)** e o **Modelo padrão**. Os padrões são `https://api.openai.com/v1` e `gpt-4o-mini`. Para outro provedor, informe o endereço e o modelo dele. APIs externas exigem HTTPS; HTTP só é aceito no próprio computador (`localhost`, `127.0.0.1` ou `[::1]`).
3. Informe a chave e clique em **Salvar API Key**. A chave é obrigatória, mesmo para um modelo local.
4. Clique em **Testar conexão** para verificar o acesso.

A ferramenta é escolhida por agente. Para conferir ou trocar, abra um projeto e vá em **Configurações → Time e agentes**, escolha a **Ferramenta** do agente e clique em **Salvar agente**. Na seleção, a API Key aparece como **OpenAI compatível**.

> Atenção: na versão atual, o onboarding e o preparo do projeto ainda exigem uma CLI de IA instalada. O uso só com API Key depende da correção da [issue #184](https://github.com/victorlanzaro-product/mirante-sabia/issues/184).

### Onde a API Key fica salva

O Mirante salva a API Key no arquivo `api-provider.json`, dentro da pasta de dados do app, junto com o endereço da API e o modelo. O caminho esperado, pelo nome em `package.json`, é:

- **macOS:** `~/Library/Application Support/mirante-sabia/api-provider.json`
- **Windows:** `%APPDATA%\mirante-sabia\api-provider.json`

[A CONFIRMAR: nome exato da pasta de dados no app instalado nos dois sistemas; o Electron usa o nome do `package.json` (`mirante-sabia`), mas o arquivo do app se chama `Mirante Sabia`, conforme `build.productName`.]

Para abrir a pasta usada pelo seu app, abra um projeto e vá em **Configurações → Privacidade e feedback → Seus dados neste computador → Abrir a pasta**.

- Quando o sistema oferece criptografia, o app cifra a chave com o `safeStorage` do Electron antes de gravar o arquivo.
- **Quando a criptografia não está disponível, o app grava a chave em texto puro nesse arquivo.** A interface não mostra um aviso diferente nesse caso. O Mirante Dev está corrigindo essa gravação em texto puro; veja [src/main/secret-store.ts](src/main/secret-store.ts).
- Ao abrir o app, uma chave que já estava salva em texto puro continua sendo lida e não é cifrada automaticamente.
- A API Key não é gravada no registro de eventos do app, e a interface mostra apenas uma versão mascarada. O app envia a chave à API configurada para autenticar as solicitações.
- Para apagar a chave, clique em **Remover chave** no mesmo painel. Isso tenta apagar o arquivo `api-provider.json`.

O Mirante não copia nem guarda os logins das CLIs de IA: cada CLI usa o próprio login.

## Modo Web local (navegador)

O mesmo app também pode expor a interface no navegador em loopback (`127.0.0.1`) protegido por token aleatório de sessão:

```bash
MIRANTE_WEB_SERVER=1 npm run dev
```

O processo principal imprime a URL pronta com `?token=...` no console; ao abrir no navegador, o token é salvo na `sessionStorage` e removido da barra de endereços.

## Rodar a partir do código

Para gerar um instalador localmente, use `npm run dist:mac` em um Mac com Apple Silicon ([guia do Mac](docs/instalar-no-mac.md)) ou `npm run dist:win` no Windows ([guia do Windows](docs/instalar-no-windows.md)).

Para rodar a partir do código, você precisa de:

- Um destes sistemas:

  | Sistema | Situação |
  | --- | --- |
  | macOS | Testado em Apple Silicon |
  | Linux | Testado em Debian 12 arm64, em contêiner com tela virtual (xvfb). Outras distribuições e x64 ainda não foram testados |
  | Windows | Plataforma da v0.1 (64-bit, x64). O terminal embutido é uma limitação conhecida da v0.1; use o modo conversa. [A CONFIRMAR: teste em Windows real antes do lançamento] |

- Node.js (veja [Versão do Node.js](#versão-do-nodejs)) e Git.
- make (Mac/Linux) ou Visual Studio Build Tools (Windows), um compilador C++ e Python 3, para compilar o terminal embutido.
- No Linux, também o `pgrep` (pacote `procps`), que o terminal usa para encerrar processos, e as bibliotecas gráficas do Electron. No Debian 12: `libgtk-3-0 libnss3 libasound2 libgbm1 libxss1 libxtst6`.
- Uma IA conectada: uma CLI de IA instalada e com login feito, ou uma API Key compatível com OpenAI (veja [Conectar uma IA](#conectar-uma-ia)).

> Atenção: na versão atual, o onboarding e o preparo do projeto ainda exigem uma CLI de IA instalada. O uso só com API Key depende da correção da [issue #184](https://github.com/victorlanzaro-product/mirante-sabia/issues/184).

### Versão do Node.js

Para rodar a partir do código ou gerar um instalador, o [package.json](package.json) declara Node.js 22.12 ou mais novo em `engines.node`. O `node-gyp` 13.2.0 fixado no [package-lock.json](package-lock.json) exige Node.js 22.22.2 ou mais novo na linha 22, 24.15 ou mais novo na linha 24, ou 26 em diante. O [scripts/rebuild-pty.cjs](scripts/rebuild-pty.cjs) usa `node-gyp@11`. Para atender ao `engines` e ao `node-gyp` 13.2, use **22.22.2 ou mais novo na linha 22, 24.15 ou mais novo na linha 24, ou 26 em diante**. O CI usa o Node.js 22 ([.github/workflows/ci.yml](.github/workflows/ci.yml)).

### Executar

```bash
npm run setup
npm run dev
```

Use `npm run setup` em vez de `npm install`: ele baixa o Electron e compila o `node-pty` para a versão certa. Se trocar a versão do Electron, rode `npm run rebuild:pty`.

### Primeira tarefa

1. Escolha como o Mirante deve agir: sempre pedir sua aprovação ou executar sozinho. Dá para mudar depois.
2. Clique no ícone de pasta no topo ou em **+ Abrir projeto** para abrir a raiz de um repositório Git (ou clonar um repositório). O app não executa `git init`. No Windows, clone o repositório com o Git fora do app e abra a pasta no Mirante. [A CONFIRMAR: clonar pelo app no Windows depende de teste]
3. Em **Configurações → Ferramentas locais**, confira a IA: se for uma CLI, veja se aparece como "Pronto" e declare o perfil pessoal dela; se for uma API Key, clique em **Testar conexão**.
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
