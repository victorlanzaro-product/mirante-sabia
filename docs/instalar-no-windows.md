# Instalar o Mirante Sabiá no Windows

O Mirante Sabiá v0.1 tem suporte ao Windows 64-bit (x64). O Windows em ARM não é suportado na v0.1. [A CONFIRMAR: versões mínimas do Windows.] [A CONFIRMAR: teste em Windows real antes do lançamento]

O terminal embutido é uma limitação conhecida da v0.1 no Windows; use o modo conversa.

Use o Mac? Veja [instalar no Mac](instalar-no-mac.md).

## Baixar

Baixe o arquivo `.exe` da versão mais recente em [Releases](https://github.com/victorlanzaro-product/mirante-sabia/releases). Se ainda não houver uma versão publicada, você pode [gerar o instalador a partir do código](#gerar-o-exe-a-partir-do-código).

Se quiser conferir o arquivo, baixe também o `SHA256SUMS.txt` da mesma release. No PowerShell, abra a pasta onde salvou o instalador e rode, trocando o nome pelo arquivo baixado:

```powershell
Get-FileHash ".\nome-do-instalador.exe" -Algorithm SHA256
```

O resultado deve ser igual ao valor desse arquivo no `SHA256SUMS.txt`, sem diferenciar maiúsculas de minúsculas.

## Instalar

1. Abra o `.exe` baixado.
2. Se aparecer o aviso do SmartScreen, siga a seção abaixo.
3. Siga as instruções do instalador. Você pode escolher a pasta de instalação.
4. Abra **Mirante Sabia** pelo atalho da área de trabalho ou pelo menu Iniciar.

### Aviso do SmartScreen

O instalador do Windows não é assinado. Por isso, o Microsoft Defender SmartScreen pode mostrar um aviso como **"O Windows protegeu o computador"**.

1. Confirme que o arquivo veio da [release oficial](https://github.com/victorlanzaro-product/mirante-sabia/releases). Se veio de outro lugar, cancele a instalação.
2. Clique em **Mais informações**.
3. Clique em **Executar assim mesmo**.

## Conectar uma IA

Instale o [Git para Windows](https://git-scm.com/downloads/win) antes de abrir um projeto. Para conferir, abra o PowerShell e rode `git --version`. Clone o repositório com o Git fora do app e, no Mirante, clique em **+ Abrir projeto** para abrir a pasta. O app não executa `git init`. [A CONFIRMAR: clonar pelo app no Windows depende de teste] Para abrir pull requests pelo app, instale também o [GitHub CLI](https://cli.github.com/) e faça login nele.

Quem usa o app instalado não precisa instalar o Node.js para o Mirante; ele só é necessário para rodar a partir do código ou gerar instaladores, ou se a CLI de IA escolhida depender dele.

| Opção | Quando usar |
| --- | --- |
| **CLI de IA** | Use se você já tem [Codex CLI](https://github.com/openai/codex), [Claude Code](https://code.claude.com/docs) ou [Cursor CLI](https://cursor.com/blog/cli) instalado e quer aproveitar o login dessa ferramenta. |
| **API Key** | Use se você não quer instalar uma CLI de IA e prefere conectar diretamente uma API compatível com OpenAI (OpenAI, OpenRouter, Ollama local etc.). |

> Atenção: na versão atual, o onboarding e o preparo do projeto ainda exigem uma CLI de IA instalada. O uso só com API Key depende da correção da [issue #184](https://github.com/victorlanzaro-product/mirante-sabia/issues/184).

### CLI de IA

Instale a ferramenta pela documentação oficial, escolhendo a versão para Windows: [Codex CLI](https://github.com/openai/codex), [Claude Code](https://code.claude.com/docs) ou [Cursor CLI](https://cursor.com/blog/cli).

Abra o PowerShell na pasta do projeto e faça login:

- Claude Code: `claude auth login`; confirme com `claude auth status`.
- Codex: `codex login`; confirme com `codex login status`.
- Cursor CLI: `agent login`; confirme com `agent status`.

No app, abra **Configurações → Ferramentas locais** e escolha **Verificar novamente**. Confira se a ferramenta aparece como "Pronto".

Claude Code e Codex atendem a todos os papéis. O Cursor CLI atua somente em conversa, leitura e revisão, e **não pode ser Dev**: para implementar tarefas, use Claude Code, Codex ou uma API Key.

Para instalar o Cursor CLI, no PowerShell rode:

```powershell
irm https://x.ai/cli/unified/install.ps1 | iex
```

O instalador coloca o comando `agent` em `%USERPROFILE%\.grok\bin` e adiciona essa pasta ao `PATH`. Depois, abra um PowerShell novo.

[A CONFIRMAR: quais CLIs de IA funcionam no Windows e qual forma de instalação de cada uma deve ser recomendada. O Mirante executa esses comandos diretamente, sem shell.]

### API Key

1. Abra **Configurações → Ferramentas locais → API Key direta (sem terminal)**.
2. Confira o **Endereço da API (Base URL)** e o **Modelo padrão**. Os padrões são `https://api.openai.com/v1` e `gpt-4o-mini`. Para outro provedor, informe o endereço e o modelo dele. APIs externas exigem HTTPS; HTTP só é aceito no próprio computador (`localhost`, `127.0.0.1` ou `[::1]`).
3. Informe a chave e clique em **Salvar API Key**. A chave é obrigatória, mesmo para um modelo local.
4. Clique em **Testar conexão** para verificar o acesso.

A ferramenta é escolhida por agente. Para conferir ou trocar, abra um projeto e vá em **Configurações → Time e agentes**, escolha a **Ferramenta** do agente e clique em **Salvar agente**. Na seleção, a API Key aparece como **OpenAI compatível**.

> Atenção: na versão atual, o onboarding e o preparo do projeto ainda exigem uma CLI de IA instalada. O uso só com API Key depende da correção da [issue #184](https://github.com/victorlanzaro-product/mirante-sabia/issues/184).

### Onde a API Key fica salva

O Mirante salva a API Key no arquivo `api-provider.json`, dentro da pasta de dados do app, junto com o endereço da API e o modelo. O caminho esperado, pelo nome em `package.json`, é:

- **Windows:** `%APPDATA%\mirante-sabia\api-provider.json`

[A CONFIRMAR: nome exato da pasta de dados no app instalado nos dois sistemas; o Electron usa o nome do `package.json` (`mirante-sabia`), mas o arquivo do app se chama `Mirante Sabia`, conforme `build.productName`.]

Para abrir a pasta usada pelo seu app, abra um projeto e vá em **Configurações → Privacidade e feedback → Seus dados neste computador → Abrir a pasta**.

- Quando o sistema oferece criptografia, o app cifra a chave com o `safeStorage` do Electron antes de gravar o arquivo.
- **Quando a criptografia não está disponível, o app grava a chave em texto puro nesse arquivo.** A interface não mostra um aviso diferente nesse caso. O Mirante Dev está corrigindo essa gravação em texto puro; veja [src/main/secret-store.ts](../src/main/secret-store.ts).
- Ao abrir o app, uma chave que já estava salva em texto puro continua sendo lida e não é cifrada automaticamente.
- A API Key não é gravada no registro de eventos do app, e a interface mostra apenas uma versão mascarada. O app envia a chave à API configurada para autenticar as solicitações.
- Para apagar a chave, clique em **Remover chave** no mesmo painel. Isso tenta apagar o arquivo `api-provider.json`.

O Mirante não copia nem guarda os logins das CLIs de IA: cada CLI usa o próprio login.

No Windows, você também pode pressionar **Windows + R**, digitar `%APPDATA%` e procurar a pasta do app.

## Desinstalar

1. Se quiser apagar a API Key, abra **Configurações → Ferramentas locais → API Key direta (sem terminal)** e clique em **Remover chave**.
2. Integre ou salve as entregas que ainda não entraram no seu projeto. As cópias de trabalho das tarefas ficam na pasta `tarefas`, dentro da pasta de dados do app.
3. Feche o Mirante Sabiá.
4. No Windows 11, abra **Configurações → Aplicativos → Aplicativos instalados**. No Windows 10, abra **Configurações → Aplicativos → Aplicativos e recursos**.
5. Encontre **Mirante Sabia** e escolha **Desinstalar**.

Por padrão, a desinstalação mantém a pasta de dados do app, incluindo o histórico e a API Key, se você não a removeu. Para apagar também esses dados, pressione **Windows + R**, digite `%APPDATA%` e exclua a pasta de dados do Mirante. Confirme qual é a pasta certa antes de desinstalar, usando **Configurações → Privacidade e feedback → Seus dados neste computador → Abrir a pasta**. Não é possível recuperar os dados excluídos.

Remover o Mirante não remove o Git nem as CLIs de IA instaladas separadamente.

## Solução de problemas

| Problema | O que fazer |
| --- | --- |
| O SmartScreen bloqueia a instalação | Confira a origem do arquivo e siga [Aviso do SmartScreen](#aviso-do-smartscreen). Se não aparecer **Executar assim mesmo**, o computador pode ter uma política que impede a abertura; fale com quem administra o computador. |
| O SHA-256 não confere | Não instale esse arquivo. Apague-o e baixe de novo o instalador e o `SHA256SUMS.txt` da mesma release. |
| O app avisa que falta o Git | Instale o [Git para Windows](https://git-scm.com/downloads/win), confira com `git --version` em um novo PowerShell e abra o Mirante de novo. A mensagem atual do app sugere `xcode-select --install`; esse comando é só para Mac. |
| O app não abre o projeto | Clone o repositório com o Git fora do app e abra a pasta no Mirante. O Mirante não cria um repositório com `git init`. [A CONFIRMAR: clonar pelo app no Windows depende de teste] |
| Uma CLI não aparece no app | Rode `where.exe claude`, `where.exe codex` ou `where.exe agent` no PowerShell para ver se o comando está no `PATH`. No Windows, o Mirante usa o `PATH` que recebe ao abrir. Feche todas as janelas do app e abra-o de novo; depois clique em **Verificar novamente** em **Configurações → Ferramentas locais**. |
| A CLI aparece sem login ou incompatível | Rode o comando de login indicado em [CLI de IA](#cli-de-ia) ou atualize a ferramenta. Volte ao app e clique em **Verificar novamente**. |
| A API Key é recusada | Confira se a chave pertence ao provedor do **Endereço da API (Base URL)**, salve-a de novo e clique em **Testar conexão**. |
| O app não alcança o endereço da API | Confira a Base URL e a conexão com a internet. Se usa um modelo local, confira se o servidor está aberto. Use HTTPS, exceto para endereços locais. |
| A API Key deixou de aparecer como configurada | Se o app não conseguir ler ou decifrar o arquivo salvo, ele continua como se não houvesse chave. Salve a chave novamente. |
| O terminal embutido não funciona | O terminal embutido é uma limitação conhecida da v0.1 no Windows. Use o modo conversa. |

Se o problema continuar, [abra uma issue](https://github.com/victorlanzaro-product/mirante-sabia/issues/new/choose). Não inclua chaves, senhas ou dados pessoais.

## Gerar o `.exe` a partir do código

Você precisa de Git, Visual Studio Build Tools (Desktop development with C++), Python 3 e Node.js.

Para rodar a partir do código ou gerar um instalador, o [package.json](../package.json) declara Node.js 22.12 ou mais novo em `engines.node`. O `node-gyp` 13.2.0 fixado no [package-lock.json](../package-lock.json) exige Node.js 22.22.2 ou mais novo na linha 22, 24.15 ou mais novo na linha 24, ou 26 em diante. O [scripts/rebuild-pty.cjs](../scripts/rebuild-pty.cjs) usa `node-gyp@11`. Para atender ao `engines` e ao `node-gyp` 13.2, use **22.22.2 ou mais novo na linha 22, 24.15 ou mais novo na linha 24, ou 26 em diante**. O CI usa o Node.js 22 ([.github/workflows/ci.yml](../.github/workflows/ci.yml)).

Na pasta do repositório, rode:

```powershell
npm run setup
npm run dist:win
```

O instalador fica na pasta `release/`.
