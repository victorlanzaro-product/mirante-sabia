# Histórico de integração de runtimes

Data: 2026-09-29

## Objetivo

Documento histórico do planejamento inicial (29/09/2026), com um bloco de estado atualizado logo abaixo. Para saber o que o código faz hoje, leia **Estado em 14/12/2026**; as demais seções registram o plano e as regras de produto que o motivaram.

Este documento é um plano. Nenhuma conta ou credencial foi conectada.

## Estado em 14/12/2026

Conferido contra `origin/main` (commit `1a6b75c`). Cada afirmação cita arquivo:linha.

### O que existe hoje

- **Dois adapters de execução.** `CodexCliAdapter` (`codex-cli`, comando `codex`, `src/runtimes/codex/runtime.ts:13-19`) e `ClaudeCodeAdapter` (`claude-code`, comando `claude`, `src/runtimes/claude/runtime.ts:21-28`). Ambos estendem `CommonCliRuntime` e são registrados no registry padrão (`src/runtimes/codex/factory.ts:11-19,25-27`).
- **Claude em modo headless.** Usa `-p --output-format stream-json --verbose`, com retomada por `--resume` e modelo por `--model` (`src/runtimes/claude/runtime.ts:30-41`). Leitura usa `--tools Read,Grep,Glob` e `--permission-mode plan`; escrita usa `--permission-mode acceptEdits` (`claude/runtime.ts:19,34-36`). Codex usa `exec --json` com `--sandbox <modo>` e `exec resume` para retomar (`codex/runtime.ts:21-28`).
- **Sem fallback silencioso de provider.** `providerOf()` lança erro e bloqueia a execução quando o provider do agente não está registrado (`src/main/orchestration-service.ts:391-395`). O fallback descrito na seção histórica foi removido.
- **Provider e modelo por agente.** O Inspector tem o seletor "Runtime" (opções indisponíveis ficam desabilitadas e mostram o motivo) e o campo "Modelo (opcional)" (`src/renderer/src/Inspector.tsx:54-56`; opções em `src/renderer/src/runtime-provider-view.ts:14-16`). O comando `setAgentRuntime` emite `agent.runtime.changed`, recusa agente humano e recusa troca com execução ativa (`src/main/command-service.ts:156-167`). Provider e modelo ficam fixados no evento de execução, o que preserva o histórico (`ARCHITECTURE.md:129`).
- **Perfis pessoais por provider.** `RuntimeProfileId` é `'codex-personal' | 'claude-personal'` e o projeto guarda `runtimeProfiles` por provider, além do campo legado `runtimeProfile` lido como Codex (`src/shared/domain.ts:17-18`). O comando `selectRuntimePersonalProfile` declara o perfil e exige workspace (`src/main/command-service.ts:144-152`). O dispatch é bloqueado, com recusa registrada, se o perfil do provider do agente não foi declarado (`src/main/runtime-profile.ts:3-8`; `src/main/orchestration-service.ts:164-168`).
- **Disponibilidade e login.** A sondagem roda `--version` e depois o comando de status de login (`codex login status`, `claude auth status`); sem login, a resposta traz a versão e o erro "sem login ativo" (`src/runtimes/cli-runtime.ts:121-146`; `codex/runtime.ts:18`; `claude/runtime.ts:27`). Antes de iniciar um dispatch, o Main confere `isAvailable()` do adapter do agente e bloqueia se indisponível (`src/main/orchestration-service.ts:171-175`). A lista por provider é exposta em `mirante:runtime:providers` (`src/main/orchestration-service.ts:582-584`; `src/preload/index.ts:60`).
- **Configurações.** Lista cada runtime registrado com status (Disponível, Sem login ou Não encontrado), versão, perfil pessoal declarado e o botão "Declarar perfil pessoal" (`src/renderer/src/App.tsx:575`; estados em `src/renderer/src/runtime-provider-view.ts:5-12`).
- **Uso informado pelo provider.** Tokens e custo só aparecem quando o provider os envia; Claude informa custo e Codex não (`ARCHITECTURE.md:117-118`).

### O que não existe hoje

- **Cursor.** Não há `ProviderId`, adapter nem referência a Cursor como runtime no código: `ProviderId` é `'codex-cli' | 'claude-code' | 'openai-compatible'` (`src/shared/domain.ts:24`). Tampouco há ação "abrir no Cursor".
- **Antigravity.** Nenhuma ocorrência no código.
- **`openai-compatible`.** Existe só como valor do tipo; não há adapter registrado (`src/runtimes/codex/factory.ts:25-27`) e `setAgentRuntime` o recusa (`src/main/command-service.ts:159`). Em Configurações não pode receber perfil (`runtime-provider-view.ts:11`; `command-service.ts:146-148`).
- **Seleção global "usar Claude nos três papéis".** A escolha é feita agente a agente no Inspector. Maestro, Dev e Reviewer nascem com `codex-cli` (`src/main/command-service.ts:255-257`), assim como os agentes criados por plano do Maestro (`src/main/command-service.ts:415`). Não há ação que troque os três de uma vez.
- **Perfil só para ambiente pessoal.** Os únicos perfis são pessoais; não há perfil de ambiente externo no tipo `RuntimeProfileId` (`src/shared/domain.ts:17`).
- **Isolamento por projeto.** A constante `project-calculator` segue como projeto padrão dos serviços do Main (`ARCHITECTURE.md:146-147`).

### Lacuna conhecida na UI

- A linha de execução no Inspector só rotula `codex-personal` como "pessoal"; qualquer outro perfil, inclusive `claude-personal`, aparece como "perfil não registrado" (`src/renderer/src/Inspector.tsx:90`).

## Estado atual confirmado (histórico, 29/09/2026)

> **Seção histórica.** Descreve o código na data do plano e está desatualizada em vários pontos: já existem adapters Codex e Claude, seleção de provider e modelo por agente e perfis pessoais por provider. Consulte **Estado em 14/12/2026**, acima. O texto abaixo foi mantido sem alteração.

- O contrato `RuntimeAdapter` e o registry já permitem adicionar runtimes sem acoplar a orquestração a uma CLI.
- Somente `codex-cli` possui adapter. `claude-code` existe no domínio, mas ainda não executa; Cursor ainda não possui `ProviderId`.
- A UI não permite selecionar provider. Maestro, Dev e Reviewer são criados com Codex como padrão.
- Se o runtime declarado por um agente não estiver registrado, `providerOf()` usa o provider padrão. Para contas separadas, esse comportamento precisa falhar explicitamente.
- O projeto usa `project-calculator` em vários serviços e um banco local compartilhado. A troca segura entre projetos externos e pessoais requer isolamento do histórico por projeto ou por perfil de dados.
- O Event Log guarda mensagens de execução. O caminho `onOutput()` persiste texto e `parsed` do provider sem passar pelo `redact()`; a sanitização atual por padrões também não garante remoção de dados externos sensíveis.

## Regras históricas de produto

1. **Identidade explícita.** Separar `provider` (Claude/Cursor/Codex) de `perfil` (ambiente externo/pessoal). O runtime não deve ser inferido do primeiro adapter disponível. Antes do dispatch, validar o perfil ativo e exibir o destino da execução.
2. **Fronteira de dados.** Um projeto externo só usa perfis pessoais autorizados pela ambiente externo. Codex pessoal fica restrito a projeto pessoal ou repositório de teste, salvo autorização específica. Um projeto não muda de fronteira de dados durante uma execução.
3. **Credenciais fora do Event Log.** O Mirante aproveita a autenticação da CLI aprovada; não solicita nem persiste tokens. O processo filho recebe somente o ambiente necessário ao perfil selecionado. Prompt, output, diff e exportação devem ser tratados como dados do projeto.
4. **Controle humano preservado.** Escrita acontece em worktree isolado; Reviewer e aprovação humana continuam antes da integração no workspace principal. Falha de autenticação ou indisponibilidade bloqueia a execução sem trocar de conta.
5. **Visibilidade.** Cada cartão de agente e execução mostra runtime, perfil, modo de acesso, disponibilidade, estado, duração e uso reportado pelo provider. Ausência de métrica aparece como desconhecida, sem estimativa inventada.

## Etapas históricas

### 0. Descoberta e autorização do ambiente externo

- Verificar localmente se as CLIs estão instaladas e qual conta cada uma usa, sem login automático: `claude auth status`, `agent whoami`/`agent status` e `codex login status` quando aplicável.
- Confirmar com a ambiente externo se Claude Code e Cursor CLI podem ser acionados por um orquestrador local, em quais repositórios, com quais regras de retenção, plugins/MCP e limites de uso. Não assumir que a licença do editor libera automação pela CLI.
- Definir dois perfis de dados: `pessoal` e `ambiente externo`. Registrar quais workspaces podem usar cada perfil e se o banco local do Mirante pode conter material externo.

**Saída:** matriz de disponibilidade e permissão por runtime. Se a autorização corporativa estiver indefinida, o piloto fica em repositório descartável sem dados da ambiente externo.

### 1. Preparar o núcleo para identidades separadas

- Remover o fallback silencioso de `providerOf()`; provider ausente, não registrado ou sem autenticação deve resultar em erro visível antes de iniciar.
- Tornar projeto/workspace e histórico local realmente isolados. Para o primeiro piloto, uma instalação/perfil de dados por fronteira já evita misturar eventos enquanto o suporte a múltiplos projetos não estiver pronto.
- Normalizar a persistência de output: selecionar campos seguros do JSONL, aplicar sanitização antes do Event Log e revisar a exportação. Não persistir objeto `parsed` arbitrário nem ambiente do processo.
- Acrescentar ao registro de execução um identificador de perfil não sensível, preservando provider, modelo, sessão e evidências.

**Aceite:** nenhuma execução troca para Codex por indisponibilidade; eventos e exportações não carregam credenciais; projeto externo não consegue escolher perfil pessoal.

### 2. Conectar um runtime externo de cada vez

- **Claude Code:** implementar `ClaudeCodeAdapter` sobre `claude -p --output-format stream-json`, com disponibilidade, parser, timeout, cancelamento, retomada e uso informado. Validar o método de autenticação externo real. O modo `--bare` não lê o login da assinatura Claude, então só usá-lo se a ambiente externo fornecer uma forma de autenticação compatível. Controlar explicitamente hooks, plugins, MCP e permissões carregados no modo escolhido.
- **Cursor:** adicionar `cursor-agent` ao domínio e implementar o adapter. Fazer um spike com `agent -p --output-format stream-json`; para integração com pedidos de permissão e sessões, avaliar `agent acp`, que expõe esse protocolo oficialmente. Escolher um caminho após testar cancelamento, aprovação, erros e retomada na versão instalada pela ambiente externo.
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
2. Depois da autorização corporativa, pilotar Claude ou Cursor em um repositório de teste aprovado pela ambiente externo. Começar por leitura, depois escrita isolada, depois o fluxo completo.
3. Adicionar o segundo runtime externo somente após o primeiro passar nos critérios de identidade, permissão, persistência e cancelamento.

**Critério de conclusão:** três perfis verificáveis aparecem no Mirante; cada um só executa nos workspaces permitidos; não há fallback entre contas; o fluxo Dev → Reviewer → humano permanece auditável e recuperável.

## Ordem sugerida de implementação

`isolamento e fail-closed` → `seleção explícita na UI` → `Claude Code` → `Cursor` → `piloto externo`.

As etapas 2 e 3 podem ser fatiadas: entregar primeiro a seleção de perfil com o adapter Codex atual, depois incorporar Claude e Cursor sem redesenhar a interface. Claude vem primeiro porque `claude-code` já existe no contrato; a ordem dos dois adapters externos pode mudar conforme a autorização e a disponibilidade local. O primeiro teste de ponta a ponta usa Codex pessoal e dados de teste.

## Decisões históricas ainda não implementadas

- A ambiente externo permite acionar Claude Code e Cursor CLI por um aplicativo local de orquestração?
- Os dois acessos externos usam login de assinatura/SSO, API corporativa ou gateway gerenciado?
- O Mirante poderá guardar prompts, outputs e diffs de repositórios externos no banco SQLite local? Qual política de retenção/exportação vale?
- Há repositórios externos aprovados para o piloto? O Codex pessoal está explicitamente excluído desses repositórios até confirmação.

## Cursor: editor versus agente executor

São duas capacidades distintas, e este plano trata somente da segunda.

- **Abrir no Cursor (editor).** Atalho para abrir o workspace ou o worktree de um agente no editor, para o operador inspecionar ou editar. Não executa agente, não usa perfil de runtime e não passa pelo `RuntimeAdapter`. Não existe hoje.
- **Cursor como agente executor (adapter).** `cursor-agent` como provider, com `ProviderId`, adapter, disponibilidade, perfil, modo de acesso e uso, como descrito na etapa 2. Não existe hoje.

Ter uma não implica a outra: a licença do editor não libera a execução pela CLI (etapa 0), e abrir o editor não exige nenhuma decisão de fronteira de dados.

## Referências oficiais

- [Claude Code: uso programático](https://code.claude.com/docs/en/headless)
- [Claude Code: autenticação e contas](https://code.claude.com/docs/en/authentication)
- [Claude Code: referência da CLI](https://code.claude.com/docs/en/cli-reference)
- [Cursor CLI: parâmetros](https://prod.cursor.com/docs/cli/reference/parameters)
- [Cursor CLI: autenticação](https://prod.cursor.com/docs/cli/reference/authentication)
- [Cursor CLI: ACP](https://prod.cursor.com/docs/cli/acp)
