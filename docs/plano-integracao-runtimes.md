# Plano de integração — Claude, Cursor e Codex

Data: 2026-09-29

## Objetivo

Permitir que o operador escolha, para cada agente do Mirante Sabiá, um runtime e uma identidade de uso verificável: Claude Code da empresa, Cursor da empresa ou Codex pessoal. O Canvas e o Inspetor devem mostrar quem executou cada etapa, com qual runtime, em qual workspace e com qual resultado.

Este documento é um plano. Nenhuma conta ou credencial foi conectada.

## Estado atual confirmado

- O contrato `RuntimeAdapter` e o registry já permitem adicionar runtimes sem acoplar a orquestração a uma CLI.
- Somente `codex-cli` possui adapter. `claude-code` existe no domínio, mas ainda não executa; Cursor ainda não possui `ProviderId`.
- A UI não permite selecionar provider. Maestro, Dev e Reviewer são criados com Codex como padrão.
- Se o runtime declarado por um agente não estiver registrado, `providerOf()` usa o provider padrão. Para contas separadas, esse comportamento precisa falhar explicitamente.
- O projeto usa `project-calculator` em vários serviços e um banco local compartilhado. A troca segura entre projetos corporativos e pessoais requer isolamento do histórico por projeto ou por perfil de dados.
- O Event Log guarda mensagens de execução. O caminho `onOutput()` persiste texto e `parsed` do provider sem passar pelo `redact()`; a sanitização atual por padrões também não garante remoção de dados corporativos sensíveis.

## Regras de produto

1. **Identidade explícita.** Separar `provider` (Claude/Cursor/Codex) de `perfil` (empresa/pessoal). O runtime não deve ser inferido do primeiro adapter disponível. Antes do dispatch, validar o perfil ativo e exibir o destino da execução.
2. **Fronteira de dados.** Um projeto corporativo só usa perfis corporativos autorizados pela empresa. Codex pessoal fica restrito a projeto pessoal ou repositório de teste, salvo autorização específica. Um projeto não muda de fronteira de dados durante uma execução.
3. **Credenciais fora do Event Log.** O Mirante aproveita a autenticação da CLI aprovada; não solicita nem persiste tokens. O processo filho recebe somente o ambiente necessário ao perfil selecionado. Prompt, output, diff e exportação devem ser tratados como dados do projeto.
4. **Controle humano preservado.** Escrita acontece em worktree isolado; Reviewer e aprovação humana continuam antes da integração no workspace principal. Falha de autenticação ou indisponibilidade bloqueia a execução sem trocar de conta.
5. **Visibilidade.** Cada cartão de agente e execução mostra runtime, perfil, modo de acesso, disponibilidade, estado, duração e uso reportado pelo provider. Ausência de métrica aparece como desconhecida, sem estimativa inventada.

## Etapas

### 0. Descoberta e autorização do ambiente corporativo

- Verificar localmente se as CLIs estão instaladas e qual conta cada uma usa, sem login automático: `claude auth status`, `agent whoami`/`agent status` e `codex login status` quando aplicável.
- Confirmar com a empresa se Claude Code e Cursor CLI podem ser acionados por um orquestrador local, em quais repositórios, com quais regras de retenção, plugins/MCP e limites de uso. Não assumir que a licença do editor libera automação pela CLI.
- Definir dois perfis de dados: `pessoal` e `empresa`. Registrar quais workspaces podem usar cada perfil e se o banco local do Mirante pode conter material corporativo.

**Saída:** matriz de disponibilidade e permissão por runtime. Se a autorização corporativa estiver indefinida, o piloto fica em repositório descartável sem dados da empresa.

### 1. Preparar o núcleo para identidades separadas

- Remover o fallback silencioso de `providerOf()`; provider ausente, não registrado ou sem autenticação deve resultar em erro visível antes de iniciar.
- Tornar projeto/workspace e histórico local realmente isolados. Para o primeiro piloto, uma instalação/perfil de dados por fronteira já evita misturar eventos enquanto o suporte a múltiplos projetos não estiver pronto.
- Normalizar a persistência de output: selecionar campos seguros do JSONL, aplicar sanitização antes do Event Log e revisar a exportação. Não persistir objeto `parsed` arbitrário nem ambiente do processo.
- Acrescentar ao registro de execução um identificador de perfil não sensível, preservando provider, modelo, sessão e evidências.

**Aceite:** nenhuma execução troca para Codex por indisponibilidade; eventos e exportações não carregam credenciais; projeto corporativo não consegue escolher perfil pessoal.

### 2. Conectar um runtime corporativo de cada vez

- **Claude Code:** implementar `ClaudeCodeAdapter` sobre `claude -p --output-format stream-json`, com disponibilidade, parser, timeout, cancelamento, retomada e uso informado. Validar o método de autenticação corporativo real. O modo `--bare` não lê o login da assinatura Claude, então só usá-lo se a empresa fornecer uma forma de autenticação compatível. Controlar explicitamente hooks, plugins, MCP e permissões carregados no modo escolhido.
- **Cursor:** adicionar `cursor-agent` ao domínio e implementar o adapter. Fazer um spike com `agent -p --output-format stream-json`; para integração com pedidos de permissão e sessões, avaliar `agent acp`, que expõe esse protocolo oficialmente. Escolher um caminho após testar cancelamento, aprovação, erros e retomada na versão instalada pela empresa.
- Reusar `RunSpec`, `RuntimeExit` e `RuntimeUsage`; guardar detalhes de CLI e parsing dentro de cada adapter.

**Aceite por adapter:** um resumo somente leitura e uma tarefa de escrita em worktree descartável terminam com provider/perfil corretos, logs legíveis, cancelamento e erro de autenticação controlados.

### 3. Expor a escolha no Mirante

- Em Configurações, mostrar os perfis disponíveis e o status de autenticação sem exibir tokens.
- No roster/Canvas, permitir escolher runtime e perfil para Maestro, Dev e Reviewer; mostrar essa escolha no cartão e no Inspetor, inclusive durante a execução.
- Na proposta do Maestro, exibir e validar a atribuição antes da aplicação. O operador pode corrigir o plano; indisponibilidade ou fronteira de dados inválida bloqueia o início.
- Na Activity e auditoria, vincular cada execução ao provider e perfil efetivamente usados.

**Aceite:** o operador consegue responder pela UI “qual agente, qual conta e qual workspace fez esta etapa?” e alterar o próximo dispatch sem alterar execuções históricas.

### 4. Pilotos e liberação gradual

1. Pilotar a seleção explícita com Codex pessoal em um repositório de teste, cobrindo planejamento, consulta, escrita, revisão, aprovação e recuperação.
2. Depois da autorização corporativa, pilotar Claude ou Cursor em um repositório de teste aprovado pela empresa. Começar por leitura, depois escrita isolada, depois o fluxo completo.
3. Adicionar o segundo runtime corporativo somente após o primeiro passar nos critérios de identidade, permissão, persistência e cancelamento.

**Critério de conclusão:** três perfis verificáveis aparecem no Mirante; cada um só executa nos workspaces permitidos; não há fallback entre contas; o fluxo Dev → Reviewer → humano permanece auditável e recuperável.

## Ordem sugerida de implementação

`isolamento e fail-closed` → `seleção explícita na UI` → `Claude Code` → `Cursor` → `piloto corporativo`.

As etapas 2 e 3 podem ser fatiadas: entregar primeiro a seleção de perfil com o adapter Codex atual, depois incorporar Claude e Cursor sem redesenhar a interface. Claude vem primeiro porque `claude-code` já existe no contrato; a ordem dos dois adapters corporativos pode mudar conforme a autorização e a disponibilidade local. O primeiro teste de ponta a ponta usa Codex pessoal e dados de teste.

## Decisões ainda necessárias

- A empresa permite acionar Claude Code e Cursor CLI por um aplicativo local de orquestração?
- Os dois acessos corporativos usam login de assinatura/SSO, API corporativa ou gateway gerenciado?
- O Mirante poderá guardar prompts, outputs e diffs de repositórios corporativos no banco SQLite local? Qual política de retenção/exportação vale?
- Há repositórios corporativos aprovados para o piloto? O Codex pessoal está explicitamente excluído desses repositórios até confirmação.

## Referências oficiais

- [Claude Code: uso programático](https://code.claude.com/docs/en/headless)
- [Claude Code: autenticação e contas](https://code.claude.com/docs/en/authentication)
- [Claude Code: referência da CLI](https://code.claude.com/docs/en/cli-reference)
- [Cursor CLI: parâmetros](https://prod.cursor.com/docs/cli/reference/parameters)
- [Cursor CLI: autenticação](https://prod.cursor.com/docs/cli/reference/authentication)
- [Cursor CLI: ACP](https://prod.cursor.com/docs/cli/acp)
