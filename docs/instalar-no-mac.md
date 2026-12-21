# Instalar o Mirante Sabiá no Mac

O instalador da fase 6 é um arquivo `.dmg` para Macs com Apple Silicon. O app usa assinatura ad-hoc local, sem certificado pago de desenvolvedor e sem notarização da Apple. Essa assinatura se destina ao Mac que gerou o app; o macOS ainda pode avisar que não consegue verificar o desenvolvedor.

1. Abra o `.dmg` e arraste **Mirante Sabiá** para **Aplicativos**.
2. Em **Aplicativos**, tente abrir **Mirante Sabiá** normalmente. Se o macOS bloquear a abertura, feche o aviso. Abra **Ajustes do Sistema → Privacidade e Segurança**, role até **Segurança** e escolha **Abrir Mesmo Assim**. Confirme a escolha no aviso que aparecer novamente e clique em **Abrir**. O botão fica disponível por cerca de uma hora depois da tentativa.

Use o comando abaixo apenas como último recurso, se o macOS continuar bloqueando este app por causa da marca de quarentena. Ele remove essa marca somente do Mirante Sabiá:

```sh
xattr -dr com.apple.quarantine "/Applications/Mirante Sabiá.app"
```

Depois, tente abrir o app pelo Finder novamente. O app lê o `PATH` configurado pelo shell de login para localizar `git`, `claude` e `codex` quando é aberto pelo Finder. Nenhuma senha ou token é copiado para o Mirante; cada ferramenta usa o login guardado pela própria CLI.

O `.dmg` é gerado com `npm run dist:mac` em um Mac com Apple Silicon. No Linux, os testes conferem a configuração de empacotamento e a leitura do `PATH`; eles não substituem a abertura do instalador num Mac.

No teste do app instalado no Mac, confira a assinatura local com:

```sh
codesign --verify --deep --strict "/Applications/Mirante Sabiá.app"
```
