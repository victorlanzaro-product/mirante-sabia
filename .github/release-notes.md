<!-- RASCUNHO: o texto final depende da revisão do Victor e pode mudar. -->

# Mirante Sabiá v0.1.0

O Mirante Sabiá é um app desktop local e de código aberto para coordenar um time de agentes de IA no seu repositório Git. O Mirante planeja, o Dev implementa, o Revisor revisa (opcional no Modo Rápido) e você decide o que entra no projeto. Esta é a primeira versão pública, disponível para macOS e Windows.

## Destaques

- **Do pedido à entrega:** descreva o que você quer e o Mirante transforma o pedido em um plano. Antes de aprovar, você vê a ferramenta e o modelo de cada agente.
- **Você decide:** integre a entrega na branch local, sem push, ou abra um pull request no GitHub, sempre com a sua confirmação.
- **Trabalho separado e registrado:** cada Dev trabalha em uma cópia separada do projeto (Git worktree), e o histórico das ações fica salvo no seu computador.
- **Escolha sua IA:** use Codex CLI, Claude Code, Cursor CLI ou uma API Key compatível com OpenAI, com ferramenta e modelo escolhidos para cada agente.
- **Acompanhe o time:** converse com os agentes por chat ou terminal, veja o time no Escritório em pixel art e trabalhe com vários projetos. A interface tem temas escuro, claro e de alto contraste.

## Downloads

- **macOS com Apple Silicon (M1 ou mais novo):** `Mirante Sabia-0.1.0-arm64.dmg`
- **Windows (64 bits, x64):** `Mirante Sabia Setup 0.1.0.exe`

Para conferir a integridade do download, use o arquivo `SHA256SUMS.txt`, publicado junto com os instaladores.

## Primeira abertura no Mac

O app para Mac não tem assinatura de desenvolvedor da Apple nem notarização. Por isso, o macOS pode bloquear a primeira abertura. Faça os passos abaixo somente se você baixou o app desta página oficial.

1. Abra o `.dmg` e arraste **Mirante Sabia** para **Aplicativos**.
2. Em **Aplicativos**, tente abrir **Mirante Sabia**. Se o macOS bloquear, feche o aviso.
3. Abra **Ajustes do Sistema > Privacidade e Segurança**, vá até **Segurança** e clique em **Abrir**. Na janela que aparece, clique em **Abrir Mesmo Assim**, digite a senha do Mac e clique em **OK**.

## Primeira abertura no Windows

Se o Windows mostrar o aviso do SmartScreen, clique em **Mais informações** e depois em **Executar assim mesmo**, somente se você baixou o instalador desta página oficial.

## Requisitos

- macOS 13 ou mais novo em Mac com Apple Silicon (M1 ou mais novo). Não há versão para Mac Intel nesta versão.
- Windows 10 ou mais novo, 64 bits (x64).
- Git instalado e um repositório Git, que você pode abrir ou clonar pelo app.
- Uma das opções de IA abaixo:
  - **CLI de IA:** Codex CLI ou Claude Code, instalado e com login feito. O Cursor CLI também funciona, mas apenas para conversa, leitura e revisão.
  - **API Key:** uma chave de API compatível com OpenAI, configurada em **Configurações > Ferramentas locais > API Key direta (sem terminal)**, sem precisar de CLI de IA [A CONFIRMAR: só vale depois da correção da issue #184; hoje o onboarding e o preparo do projeto exigem uma CLI]. A chave fica no arquivo `api-provider.json`, na pasta de dados do app, cifrada pelo sistema. [A CONFIRMAR: revisar esta frase depois que o Mirante Dev remover a gravação em texto puro quando a criptografia não está disponível]
- Para abrir pull requests pelo app, também é preciso usar o GitHub CLI (`gh`).

## Limitações conhecidas

- O terminal embutido ainda não funciona no Windows; use o modo conversa.
- O Cursor CLI não pode atuar como Dev. Para implementar tarefas, use Codex CLI, Claude Code ou API Key.
- A tradução para inglês é parcial: a maior parte da interface continua em português.
- Se você salvar um comando de verificação, o app mostra um aviso no primeiro uso e o executa com as suas permissões, fora do isolamento do agente, e ele pode executar código escrito pelo agente.
- Como o projeto ainda está na versão 0.x, a interface e os dados salvos podem mudar entre versões.

## Guias de instalação

- [Instalar no Mac](https://github.com/victorlanzaro-product/mirante-sabia/blob/main/docs/instalar-no-mac.md)
- [Instalar no Windows](https://github.com/victorlanzaro-product/mirante-sabia/blob/main/docs/instalar-no-windows.md)

## Licença

Código e documentação sob a licença [MIT](https://github.com/victorlanzaro-product/mirante-sabia/blob/main/LICENSE).

## Encontrou um problema?

[Abra uma issue no GitHub](https://github.com/victorlanzaro-product/mirante-sabia/issues/new/choose) ou use **Configurações > Privacidade e feedback** no app. Você revisa o relato antes de ele ser publicado no GitHub.

Para vulnerabilidades, não abra uma issue pública. Use o [canal privado do GitHub](https://github.com/victorlanzaro-product/mirante-sabia/security/advisories/new), conforme explica o [SECURITY.md](https://github.com/victorlanzaro-product/mirante-sabia/blob/main/SECURITY.md).
