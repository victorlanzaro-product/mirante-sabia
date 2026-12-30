# Instalar o Mirante Sabiá no Mac

O instalador é um arquivo `.dmg` para macOS 13 ou mais novo, em Macs com Apple Silicon (M1 ou mais novo).

Você pode baixar o instalador ou gerá-lo no seu Mac:

- **Baixar:** pegue o `.dmg` da versão mais recente em [Releases](https://github.com/victorlanzaro-product/mirante-sabia/releases). Se ainda não houver uma versão publicada, gere o seu.
- **Gerar no seu Mac:** siga [Gerar o `.dmg` a partir do código](#gerar-o-dmg-a-partir-do-código).

Se quiser conferir o arquivo baixado, baixe também o `SHA256SUMS.txt` da mesma release e rode `shasum -a 256 caminho/do/arquivo.dmg`. O resultado deve ser igual ao valor desse arquivo no `SHA256SUMS.txt`.

A v0.1 não tem assinatura de desenvolvedor nem notarização da Apple. O app tem assinatura ad-hoc: ela permite conferir que os arquivos não foram alterados depois da assinatura, mas não identifica quem os publicou. Por isso, o Gatekeeper, a proteção do macOS, costuma bloquear a primeira abertura do app baixado e avisar que não consegue verificar o desenvolvedor.

Use o Windows? Veja [instalar no Windows](instalar-no-windows.md).

## Instalar e abrir

O arquivo do app se chama `Mirante Sabia.app`, sem acento.

1. Abra o `.dmg` e arraste **Mirante Sabia** para **Aplicativos**.
2. Em **Aplicativos**, tente abrir **Mirante Sabia** normalmente. Se o macOS bloquear a abertura, feche o aviso.

### Liberar o app no Gatekeeper

Faça isso somente se você baixou o app da [release oficial](https://github.com/victorlanzaro-product/mirante-sabia/releases) ou gerou o app você mesmo.

**Preferencial, no macOS 13, 14 e 15:** tente abrir o app. Se o macOS bloquear, feche o aviso. Abra **Ajustes do Sistema → Privacidade e Segurança**, vá até a seção **Segurança** e clique em **Abrir**. No diálogo, clique em **Abrir Mesmo Assim**. Digite a senha do Mac e clique em **OK**. O botão fica disponível por cerca de uma hora depois da tentativa; se ele sumir, tente abrir o app de novo.

**Somente no macOS 13 e 14:** outra opção é clicar com o botão direito em **Mirante Sabia**, na pasta **Aplicativos**, escolher **Abrir** e confirmar em **Abrir**. A partir do macOS 15, isso não libera mais o app no Gatekeeper; use **Ajustes do Sistema**. Veja as [orientações da Apple](https://support.apple.com/guide/mac-help/open-a-mac-app-from-an-unknown-developer-mh40616/mac).

Use o comando abaixo apenas como último recurso, se o macOS continuar bloqueando este app por causa da marca de quarentena. Ele remove essa marca somente do Mirante Sabiá:

```sh
xattr -dr com.apple.quarantine "/Applications/Mirante Sabia.app"
```

Depois, tente abrir o app pelo Finder novamente.

Para conferir a assinatura do app instalado, rode o comando abaixo. Se estiver tudo certo, ele não mostra nada:

```sh
codesign --verify --deep --strict "/Applications/Mirante Sabia.app"
```

## Conectar uma IA

Instale o Git antes de abrir um projeto. No Mac, `xcode-select --install` instala as ferramentas de linha de comando da Apple, que incluem o Git. Abra a raiz de um repositório Git pelo app; ele não executa `git init`.

Quem usa o app instalado não precisa instalar o Node.js para o Mirante; ele só é necessário para rodar a partir do código ou gerar instaladores, ou se a CLI de IA escolhida depender dele.

| Opção | Quando usar |
| --- | --- |
| **CLI de IA** | Use se você já tem [Codex CLI](https://github.com/openai/codex), [Claude Code](https://code.claude.com/docs) ou [Cursor CLI](https://cursor.com/blog/cli) instalado e quer aproveitar o login dessa ferramenta. |
| **API Key** | Use se você não quer instalar uma CLI de IA e prefere conectar diretamente uma API compatível com OpenAI (OpenAI, OpenRouter, Ollama local etc.). |

> Atenção: na versão atual, o onboarding e o preparo do projeto ainda exigem uma CLI de IA instalada. O uso só com API Key depende da correção da [issue #184](https://github.com/victorlanzaro-product/mirante-sabia/issues/184).

### CLI de IA

Quando é aberto pelo Finder, o app lê o `PATH` configurado pelo shell de login para localizar `git`, `claude`, `codex` e `agent` (Cursor CLI).

Instale a ferramenta e faça login no Terminal, dentro da pasta do projeto:

- Claude Code: `claude auth login`; confirme com `claude auth status`.
- Codex: `codex login`; confirme com `codex login status`.
- Cursor CLI: `agent login`; confirme com `agent status`.

No app, abra **Configurações → Ferramentas locais** e escolha **Verificar novamente**. Confira se a ferramenta aparece como "Pronto".

Claude Code e Codex atendem a todos os papéis. O Cursor CLI atua somente em conversa, leitura e revisão, e **não pode ser Dev**: para implementar tarefas, use Claude Code, Codex ou uma API Key.

Para instalar o Cursor CLI, use `curl https://cursor.com/install -fsSL | bash`. O executável se chama `agent`. Veja a [apresentação oficial do CLI Cursor](https://cursor.com/blog/cli) e a [orientação da equipe Cursor sobre login e status](https://forum.cursor.com/t/cursor-cli-uses-integrations-user-api-keys-for-command-line-failed/153337).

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

[A CONFIRMAR: nome exato da pasta de dados no app instalado nos dois sistemas; o Electron usa o nome do `package.json` (`mirante-sabia`), mas o arquivo do app se chama `Mirante Sabia`, conforme `build.productName`.]

Para abrir a pasta usada pelo seu app, abra um projeto e vá em **Configurações → Privacidade e feedback → Seus dados neste computador → Abrir a pasta**.

- Quando o sistema oferece criptografia, o app cifra a chave com o `safeStorage` do Electron antes de gravar o arquivo.
- **Quando a criptografia não está disponível, o app grava a chave em texto puro nesse arquivo.** A interface não mostra um aviso diferente nesse caso. O Mirante Dev está corrigindo essa gravação em texto puro; veja [src/main/secret-store.ts](../src/main/secret-store.ts).
- Ao abrir o app, uma chave que já estava salva em texto puro continua sendo lida e não é cifrada automaticamente.
- A API Key não é gravada no registro de eventos do app, e a interface mostra apenas uma versão mascarada. O app envia a chave à API configurada para autenticar as solicitações.
- Para apagar a chave, clique em **Remover chave** no mesmo painel. Isso tenta apagar o arquivo `api-provider.json`.

O Mirante não copia nem guarda os logins das CLIs de IA: cada CLI usa o próprio login.

## Gerar o `.dmg` a partir do código

Você precisa de um Mac com Apple Silicon, Git, make, um compilador C++, Python 3 e Node.js.

Para rodar a partir do código ou gerar um instalador, o [package.json](../package.json) declara Node.js 22.12 ou mais novo em `engines.node`. O `node-gyp` 13.2.0 fixado no [package-lock.json](../package-lock.json) exige Node.js 22.22.2 ou mais novo na linha 22, 24.15 ou mais novo na linha 24, ou 26 em diante. O [scripts/rebuild-pty.cjs](../scripts/rebuild-pty.cjs) usa `node-gyp@11`. Para atender ao `engines` e ao `node-gyp` 13.2, use **22.22.2 ou mais novo na linha 22, 24.15 ou mais novo na linha 24, ou 26 em diante**. O CI usa o Node.js 22 ([.github/workflows/ci.yml](../.github/workflows/ci.yml)).

Na pasta do repositório, rode:

```sh
npm run setup
npm run dist:mac
```

O instalador fica na pasta `release/`.

Só se a sua rede usar um proxy corporativo e o download falhar com um erro de certificado, como `SELF_SIGNED_CERT_IN_CHAIN`, repita os comandos usando os certificados do Keychain:

```sh
NODE_USE_SYSTEM_CA=1 npm run setup
NODE_USE_SYSTEM_CA=1 npm run dist:mac
```
