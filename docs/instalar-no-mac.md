# Instalar o Mirante Sabiá no Mac

O instalador da fase 6 é um arquivo `.dmg` para Macs com Apple Silicon. O app usa assinatura ad-hoc local, sem certificado pago de desenvolvedor e sem notarização da Apple. Essa assinatura se destina ao Mac que gerou o app; o macOS ainda pode avisar que não consegue verificar o desenvolvedor.

1. Abra o `.dmg` e arraste **Mirante Sabiá** para **Aplicativos**.
2. Em **Aplicativos**, tente abrir **Mirante Sabiá** normalmente. Se o macOS bloquear a abertura, feche o aviso. Abra **Ajustes do Sistema → Privacidade e Segurança**, role até **Segurança** e escolha **Abrir Mesmo Assim**. Confirme a escolha no aviso que aparecer novamente e clique em **Abrir**. O botão fica disponível por cerca de uma hora depois da tentativa.

Use o comando abaixo apenas como último recurso, se o macOS continuar bloqueando este app por causa da marca de quarentena. Ele remove essa marca somente do Mirante Sabiá:

```sh
xattr -dr com.apple.quarantine "/Applications/Mirante Sabiá.app"
```

Depois, tente abrir o app pelo Finder novamente. O app lê o `PATH` configurado pelo shell de login para localizar `git`, `claude`, `codex` e `agent` (Cursor CLI) quando é aberto pelo Finder. Nenhuma senha ou token é copiado para o Mirante; cada ferramenta usa o login guardado pela própria CLI.

O `.dmg` é gerado com `npm run dist:mac` em um Mac com Apple Silicon. No Linux, os testes conferem a configuração de empacotamento e a leitura do `PATH`; eles não substituem a abertura do instalador num Mac.

## Conferir as ferramentas conectadas

No app, abra **Configurações → Ferramentas** e confira o estado de cada CLI. Se estiver sem login, abra o Terminal, entre na pasta do projeto e execute o comando indicado. Depois volte ao app e escolha **Verificar novamente**. O Mirante não copia nem guarda senhas ou tokens.

- Claude Code: `claude auth login`; confirme com `claude auth status`.
- Codex: `codex login`; confirme com `codex login status`.
- Cursor CLI: `agent login`; confirme com `agent status`.

O roteiro do Cursor CLI usa o executável `agent`, a instalação `curl https://cursor.com/install -fsSL | bash`, o login `agent login` e o estado `agent status`, conforme a [apresentação oficial do CLI Cursor](https://cursor.com/blog/cli) e a [orientação da equipe Cursor sobre login e status](https://forum.cursor.com/t/cursor-cli-uses-integrations-user-api-keys-for-command-line-failed/153337). O login real de cada ferramenta ainda deve ser confirmado no Mac de teste; os testes Linux usam executáveis simulados.

No teste do app instalado no Mac, confira a assinatura local com:

```sh
codesign --verify --deep --strict "/Applications/Mirante Sabiá.app"
```
