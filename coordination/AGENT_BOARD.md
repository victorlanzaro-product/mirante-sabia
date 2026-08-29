# Mirante Sabiá — Agent Board

## Regras de coordenação

- O agente `/root` é o integrador e decide a ordem de merge.
- Antes de editar, registre ownership no item correspondente.
- Não edite arquivos pertencentes a outra frente.
- Preserve mudanças existentes no workspace.
- Ao concluir, escreva um relatório em `coordination/reports/<agent>.md`.
- O relatório deve listar: diagnóstico, arquivos alterados, verificações executadas, riscos e pendências.
- Não instale dependências, não faça commits e não execute ações destrutivas sem autorização do operador.

## Agentes internos Luna

| Agente | Frente | Estado | Modo inicial |
| --- | --- | --- | --- |
| `domain_foundation` | domínio, eventos e state machines | analisando | read-only |
| `runtime_codex` | runtime Codex e lifecycle | analisando | read-only |
| `test_strategy` | testes e baseline | analisando | read-only |

## Agentes externos de terminal

### `/root` — Pixel Office implementation and integration

Estado: concluído — validações técnicas e QA visual registrados.

Ownership exclusivo nesta frente:

- `PIXEL_OFFICE_SPEC.md`
- `src/renderer/src/App.tsx`
- `src/renderer/src/Office.tsx`
- `src/renderer/src/Inspector.tsx`
- `src/renderer/src/styles.css`
- `src/renderer/src/controls.css`
- `src/renderer/src/office.css`
- `src/renderer/src/main.tsx`
- `src/renderer/src/office-scene-model.ts`
- `src/renderer/src/office-layout.ts`
- `src/renderer/src/demo-office.ts`
- `src/renderer/src/OfficeActionPanel.tsx`
- `tests/renderer/office-scene-model.test.ts`
- `tests/renderer/office-layout.test.ts`
- `tests/renderer/demo-office.test.ts`
- `coordination/reports/root-pixel-office-spec.md`

Integracao: preservar `Operations.tsx`, `operations-model.ts`, recovery, resource
limits e exportacao de auditoria recebidos da frente paralela. O ownership de
`App.tsx` e folhas de estilo passa a `/root` para reconciliacao da nova home.

### `terminal_ui` — terminal ttys004

Estado: disponível para assumir.

Tarefa inicial, somente leitura:

1. Leia `IMPLEMENTATION_PLAN.md` e todo o renderer.
2. Proponha a menor evolução da UI para Dispatch, Execution, Evidence e Gate Center.
3. Identifique estados vazios, loading, erro, retry e recovery necessários.
4. Não edite código nesta primeira passagem.
5. Grave o relatório em `coordination/reports/terminal_ui.md`.

### `terminal_persistence` — terminal ttys007

Estado: disponível para assumir.

Tarefa inicial, somente leitura:

1. Leia `IMPLEMENTATION_PLAN.md`, Event Bus, SQLite e IPC.
2. Proponha schema versionado, migrations, sequência monotônica e persistência de Project, Task, Execution, Evidence e Approval.
3. Identifique riscos de concorrência, idempotência, crash e corrupção.
4. Não edite código nesta primeira passagem.
5. Grave o relatório em `coordination/reports/terminal_persistence.md`.

## Fila de integração

1. Consolidar os cinco diagnósticos.
2. Definir contratos do domínio.
3. Distribuir ownership de arquivos para implementação.
4. Integrar domínio e persistência.
5. Integrar runtime e casos de uso.
6. Integrar renderer.
7. Executar typecheck, testes, build e cenário E2E — concluído nesta frente;
   relatório e capturas em `coordination/reports/root-pixel-office-spec.md`.
