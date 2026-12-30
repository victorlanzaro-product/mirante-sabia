# Instalar o Mirante Sabiá no Mac

O Mac com Apple Silicon é a plataforma principal. O instalador é um arquivo `.dmg` só para Macs com Apple Silicon (M1 ou mais novo) e macOS 13 ou mais novo. Você pode baixá-lo ou gerá-lo no seu Mac:

- **Baixar:** pegue o `.dmg` da versão mais recente em [Releases](https://github.com/victorlanzaro-product/mirante-sabia/releases). Se ainda não houver uma versão publicada, gere o seu.
- **Gerar no seu Mac:** siga [Gerar o `.dmg` a partir do código](#gerar-o-dmg-a-partir-do-código).

O app tem assinatura ad-hoc: ela permite conferir que os arquivos não foram alterados depois da assinatura, mas não identifica quem os publicou. Não há certificado pago de desenvolvedor nem notarização da Apple. Por isso, o macOS costuma bloquear a primeira abertura do app baixado e avisar que não consegue verificar o desenvolvedor.

## Instalar e abrir

O arquivo do app se chama `Mirante Sabia.app`, sem acento.

1. Abra o `.dmg` e arraste o Mirante Sabia para Aplicativos.
2. Dê dois cliques nele. O macOS vai avisar que não pode verificar o app. Isso é esperado, porque o Mirante ainda não tem a assinatura paga da Apple. Feche o aviso.
3. Vá em Ajustes do Sistema > Privacidade e Segurança e role até Segurança.
4. Clique em "Abrir Mesmo Assim". O botão fica disponível por cerca de 1 hora depois do passo 2.
5. Quando o aviso aparecer de novo, clique em "Abrir" e digite sua senha se o Mac pedir.
6. Nas próximas vezes, é só abrir normalmente.

Se o botão não aparecer, tente abrir de novo.

### Último recurso

Use o comando abaixo **apenas como último recurso**, se o macOS continuar bloqueando este app por causa da marca de quarentena. Ele remove essa marca somente do Mirante Sabia:

```sh
xattr -dr com.apple.quarantine "/Applications/Mirante Sabia.app"
```

Depois, tente abrir o app pelo Finder novamente.

Para conferir a assinatura do app instalado, rode o comando abaixo. Se estiver tudo certo, ele não mostra nada:

```sh
codesign --verify --deep --strict "/Applications/Mirante Sabia.app"
```

## Conferir as ferramentas conectadas

Quando é aberto pelo Finder, o app lê o `PATH` configurado pelo shell de login para localizar `git`, `claude`, `codex` e `agent` (Cursor CLI). O Mirante não copia nem guarda senhas ou tokens: cada ferramenta usa o login guardado pela própria CLI.

No app, abra **Configurações → Ferramentas** e confira o estado de cada CLI. Se estiver sem login, abra o Terminal, entre na pasta do projeto e execute o comando indicado. Depois volte ao app e escolha **Verificar novamente**.

- Claude Code: `claude auth login`; confirme com `claude auth status`.
- Codex: `codex login`; confirme com `codex login status`.
- Cursor CLI: `agent login`; confirme com `agent status`.

Claude Code e Codex atendem a todos os papéis. O Cursor CLI atua somente em conversa, leitura e revisão, e não pode ser Dev: para implementar tarefas, você precisa do Claude Code ou do Codex.

Para instalar o Cursor CLI, use `curl https://cursor.com/install -fsSL | bash`. O executável se chama `agent`. Veja a [apresentação oficial do CLI Cursor](https://cursor.com/blog/cli) e a [orientação da equipe Cursor sobre login e status](https://forum.cursor.com/t/cursor-cli-uses-integrations-user-api-keys-for-command-line-failed/153337).

## Gerar o `.dmg` a partir do código

Você precisa de um Mac com Apple Silicon, Git, make, um compilador C++, Python 3 e Node.js 22.22.2 ou mais novo na linha 22, 24.15 ou mais novo na linha 24, ou 26 em diante. Na pasta do repositório, rode:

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
