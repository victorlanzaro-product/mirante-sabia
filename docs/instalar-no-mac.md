# Instalar o Mirante Sabiá no Mac

O instalador da fase 6 é um arquivo `.dmg` para Macs com Apple Silicon. A versão atual não tem assinatura nem notarização da Apple, então o macOS pode avisar que não consegue verificar o desenvolvedor.

1. Abra o `.dmg` e arraste **Mirante Sabiá** para **Aplicativos**.
2. No Finder, abra **Aplicativos**, clique com o botão direito em **Mirante Sabiá** e escolha **Abrir**. Confirme **Abrir** no aviso do macOS.

Se ainda não abrir, feche o app e, no Terminal, remova a marca de quarentena apenas deste app:

```sh
xattr -dr com.apple.quarantine "/Applications/Mirante Sabiá.app"
```

Depois, tente abrir o app pelo Finder novamente. O app lê o `PATH` configurado pelo shell de login para localizar `git`, `claude` e `codex` quando é aberto pelo Finder. Nenhuma senha ou token é copiado para o Mirante; cada ferramenta usa o login guardado pela própria CLI.

O `.dmg` é gerado com `npm run dist:mac` em um Mac com Apple Silicon. No Linux, os testes conferem a configuração de empacotamento e a leitura do `PATH`; eles não substituem a abertura do instalador num Mac.
