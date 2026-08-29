# Mirante Sabiá — SPEC v0.1

## Objetivo

Construir um desktop local para coordenar um pequeno squad de agentes de IA. O usuário vê a execução como trabalho real: tarefas transitam entre pessoas/agentes, mensagens formam uma trilha auditável e o Pixel Office reflete o estado operacional sem ser sua fonte de verdade.

O MVP prova uma única jornada ponta a ponta: **Criar uma calculadora web**. Não é objetivo do MVP fornecer múltiplos provedores, colaboração remota, execução paralela complexa, marketplace de agentes ou automação sem aprovação.

## Fluxo do produto

1. **Projeto** — o usuário cria/abre um projeto e descreve o resultado desejado.
2. **Squad** — o projeto contém Maestro, Dev e Reviewer, todos modelados como `Agent`.
3. **Canvas** — exibe a topologia e as conexões de trabalho; uma tarefa tem sempre um responsável atual.
4. **Run** — o Maestro decompõe a solicitação, delega ao Dev e acompanha eventos de runtime.
5. **Pixel Office** — visualização PixiJS derivada do estado: Dev trabalhando, Reviewer revisando, Maestro aguardando e sinalizando intervenção humana.
6. **Entrega** — o Reviewer aprova ou devolve o trabalho; quando aprovado, o Maestro solicita aprovação humana antes de registrar a entrega.

## Entidades

| Entidade | Responsabilidade |
| --- | --- |
| `Project` | Escopo, objetivo, status, configurações e identificação do trabalho. |
| `Agent` | Membro do squad, papel, runtime e estado atual. |
| `Task` | Unidade delegável, com responsável, estado, entradas e resultado. |
| `Event` | Registro imutável, ordenado e com payload tipado do que ocorreu. |
| `Context` | Informação compartilhada, com escopo e permissões de leitura. |
| `Artifact` | Arquivo, link ou texto produzido por uma tarefa. |
| `Connection` | Relação direcionada entre agentes, tarefas ou artefatos no Canvas. |

## Critérios da primeira slice

- Criar um projeto de exemplo e três agentes.
- Exibir no Canvas Maestro → Dev → Reviewer → Humano.
- Emitir, persistir e projetar eventos para cada transição.
- Atualizar a Activity e o Office a partir da mesma store, sem comunicação direta entre as telas.
- Pausar em `human.approval.requested`; concluir somente depois de `human.approval.granted`.
- Preservar o contrato para o futuro `CodexRuntime`, mesmo usando demonstração local inicialmente.

## Estados de tarefa

`draft → queued → in_progress → in_review → awaiting_human → completed`

Qualquer estado ativo pode ir para `failed`; uma revisão reprovada retorna a tarefa para `queued` sob responsabilidade do Dev.
