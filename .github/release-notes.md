<!-- RASCUNHO: o texto final depende da revisão do Victor e pode mudar.
Não publicar sem aprovação. Antes de publicar:
- Confirmar a versão final e quais plataformas entram no lançamento.
- Remover este comentário.
-->

# Mirante Sabiá v0.1.0

**Coordene um time de agentes de IA no seu repositório, direto do seu computador.** O Mirante planeja, os agentes implementam e revisam, e você decide o que entra no projeto.

Esta é a primeira versão pública, ainda em desenvolvimento. O Mac com Apple Silicon é a plataforma principal. Abaixo estão os instaladores para Mac e Windows e o passo a passo para abrir o app pela primeira vez.

![Escritório em pixel art do Cerrado com agentes representados por animais](https://raw.githubusercontent.com/victorlanzaro-product/mirante-sabia/main/outputs/04-escritorio-agentes.png)

*Imagem da demonstração, com dados fictícios.*

## Destaques

- **Planejamento com o Mirante.** Descreva o que você quer fazer. O Mirante divide o pedido em tarefas e mostra quem faz cada uma, com qual ferramenta e modelo de IA. Você pode editar, rejeitar ou aprovar o plano antes de começar.
- **Escritório do Cerrado.** O Mirante é um sabiá-laranjeira, e os outros agentes aparecem como bichos em uma floresta em pixel art. A pose de cada um mostra se ele está trabalhando, revisando, bloqueado, esperando você ou parado.
- **Trabalho em cópias separadas.** Cada desenvolvedor trabalha em uma cópia própria do repositório (Git worktree), a partir do último commit. Acompanhe as tarefas pela conversa e pelo código, ou pelo quadro de tarefas. No Mac, também há um terminal embutido.
- **Revisão e decisão com você.** Um agente revisor pode conferir a entrega antes de ela chegar até você. No Modo Rápido, dá para dispensar essa revisão. Você aprova a entrega, pede ajustes, integra na branch local ou abre um pull request no GitHub. Integrar localmente não envia nada ao remoto; o pull request só é criado depois da sua confirmação.
- **Escolha da IA.** Use Claude Code ou Codex CLI, ou configure uma API compatível com OpenAI em **Configurações → Ferramentas locais**, no cartão **API Key direta**. Você escolhe a ferramenta e o modelo de cada agente. O Cursor CLI também pode ser usado para conversa, leitura e revisão.
- **Vários projetos e histórico local.** Abra a pasta de um repositório Git ou clone um repositório pela interface e alterne entre projetos. O histórico fica registrado no seu computador e pode ser consultado em **Atividade**.

## Downloads

Baixe o instalador no GitHub: [Releases do Mirante Sabiá](https://github.com/victorlanzaro-product/mirante-sabia/releases).

| Plataforma | Arquivo |
| --- | --- |
| macOS em Apple Silicon (M1 ou mais novo) | `.dmg` com `arm64` no nome |
| Windows 64 bits | Instalador `.exe` com `x64` no nome |

Para descobrir qual é o seu Mac, abra o menu Apple → **Sobre Este Mac**. O instalador do Mac é só para Apple Silicon: se aparecer **Chip**, use o `.dmg` com `arm64`.

Se quiser conferir se o download chegou sem alterações, use o arquivo `SHA256SUMS.txt` desta release. No Mac, rode `shasum -a 256 nome-do-arquivo.dmg`. No Windows, no PowerShell, rode `Get-FileHash .\nome-do-arquivo.exe -Algorithm SHA256`. Troque pelo nome real do arquivo e compare o resultado com a linha correspondente em `SHA256SUMS.txt`.

## Primeira abertura

O macOS ou o Windows podem mostrar um aviso quando você abrir o app pela primeira vez. Esta versão do Mirante Sabiá ainda não usa um certificado pago de desenvolvedor, e o app para Mac não passou pela notarização da Apple. Por isso, o sistema não consegue confirmar quem publicou o arquivo e pede a sua confirmação.

Baixe o app somente pela [página de Releases do Mirante Sabiá](https://github.com/victorlanzaro-product/mirante-sabia/releases). Não é preciso desativar as proteções do sistema.

### macOS

O nome do app no Finder é **Mirante Sabia**, sem acento.

1. Abra o `.dmg` e arraste o Mirante Sabia para Aplicativos.
2. Dê dois cliques nele. O macOS vai avisar que não pode verificar o app. Isso é esperado, porque o Mirante ainda não tem a assinatura paga da Apple. Feche o aviso.
3. Vá em Ajustes do Sistema > Privacidade e Segurança e role até Segurança.
4. Clique em "Abrir Mesmo Assim". O botão fica disponível por cerca de 1 hora depois do passo 2.
5. Quando o aviso aparecer de novo, clique em "Abrir" e digite sua senha se o Mac pedir.
6. Nas próximas vezes, é só abrir normalmente.

Se o botão não aparecer, tente abrir de novo.

**Último recurso:** se o macOS ainda bloquear a abertura e você tiver certeza de que baixou o arquivo das [Releases do Mirante Sabiá](https://github.com/victorlanzaro-product/mirante-sabia/releases), abra o Terminal e rode o comando abaixo. Ele remove a marca de quarentena somente deste app.

```sh
xattr -dr com.apple.quarantine "/Applications/Mirante Sabia.app"
```

Depois, abra o **Mirante Sabia** pelo Finder.

Mais detalhes no [guia de instalação no Mac](https://github.com/victorlanzaro-product/mirante-sabia/blob/main/docs/instalar-no-mac.md).

### Windows

1. Abra o `.exe`.
2. Em "O Windows protegeu o computador", clique em "Mais informações".
3. Confira se o arquivo veio das Releases do Mirante Sabiá e clique em "Executar assim mesmo".
4. Siga o instalador.

Em computadores gerenciados por uma empresa, a opção **"Executar assim mesmo"** pode não aparecer. Nesse caso, fale com a pessoa responsável pelo computador.

Mais detalhes no [guia de instalação no Windows](https://github.com/victorlanzaro-product/mirante-sabia/blob/main/docs/instalar-no-windows.md).

## Como começar

1. Conecte uma ferramenta de IA instalada e com login feito, ou configure uma API compatível com OpenAI.
2. Escolha a pasta de um repositório Git ou clone um repositório.
3. Confira o time sugerido.
4. Escreva seu primeiro pedido e revise o plano do Mirante.

Quer ver o app antes de instalar? Abra a [demonstração no navegador](https://victorlanzaro-product.github.io/mirante-sabia/?demo=ipe). Ela usa dados fictícios e não executa agentes.

## Requisitos

- **Mac:** macOS 13 ou mais novo, em Apple Silicon.
- **Windows:** Windows 10 ou 11, 64 bits (x64).
- **[Git](https://git-scm.com/downloads)** instalado e um repositório Git com pelo menos um commit.
- **Uma opção de IA:**
  - [Claude Code](https://code.claude.com/docs), instalado e com login (`claude auth login`); ou
  - [Codex CLI](https://github.com/openai/codex), instalado e com login (`codex login`); ou
  - uma API compatível com OpenAI, como OpenAI, OpenRouter ou Ollama local.
  - Opcional: [Cursor CLI](https://cursor.com), com login (`agent login`), somente para conversa, leitura e revisão.
- **Para abrir pull requests no GitHub:** [GitHub CLI](https://cli.github.com/) (`gh`) instalado e com login.

Quem usa um serviço de IA externo segue os limites e os custos da própria conta nesse serviço.

## Problemas conhecidos

- **Terminal no Windows:** o terminal embutido não funciona no Windows. Use o modo **Conversa**. Essa é uma limitação conhecida desta versão.
- **Editores externos no Windows:** abrir o projeto diretamente no Cursor, no Visual Studio Code ou no Zed só está disponível no Mac. No Windows, use **Abrir pasta** e depois abra o projeto no seu editor.
- **Cursor CLI limitado:** o Cursor só faz conversa, leitura e revisão. Se você usa o Cursor, precisa configurar também Claude Code, Codex CLI ou uma API compatível com OpenAI para que um agente implemente as tarefas.
- **Alterações sem commit:** os desenvolvedores começam a partir do último commit. Faça commit das alterações que precisam entrar na cópia de trabalho.
- **Comando de verificação:** se você salvar um comando como `npm test`, o app o executa com as suas permissões, fora do isolamento do agente. Esse comando pode executar código escrito pelo agente. Use apenas em projetos de confiança.
- **Chave de API:** o app cifra a chave quando a criptografia do sistema está disponível. Se ela não estiver, esta versão salva a chave sem criptografia, em um arquivo local com acesso restrito ao seu usuário.
- **Tradução parcial:** parte da interface está traduzida para o inglês; o restante continua em português.
- **Versão 0.x:** a interface e os dados gravados podem mudar entre versões.

O histórico fica no seu computador, mas o conteúdo lido pelos agentes é enviado ao provedor de IA que você escolheu. Veja os detalhes em **Configurações → Privacidade e feedback**.

Encontrou um problema ou tem uma sugestão? [Abra uma issue](https://github.com/victorlanzaro-product/mirante-sabia/issues/new/choose). Para relatar uma vulnerabilidade, siga a [política de segurança](https://github.com/victorlanzaro-product/mirante-sabia/blob/main/SECURITY.md).
