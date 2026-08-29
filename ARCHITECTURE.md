# Arquitetura — v0.1

## Princípios

- **Core antes da interface:** regras e transições pertencem ao domínio.
- **Eventos são o contrato:** interfaces observam eventos; não se notificam mutuamente.
- **Office é uma projeção:** PixiJS nunca altera tarefas diretamente.
- **Runtime por porta:** Codex CLI é o primeiro adaptador, isolado da orquestração.
- **Persistência local:** SQLite guarda o log de eventos e projeções recuperáveis.

## Camadas

```text
React UI (Canvas / Activity / Pixel Office)
             ↓ observa
Zustand projection store ← IPC stream ← Event Bus → SQLite event repository
             ↑ aplica                         ↑
       Core reducer / use cases         Runtime adapters
                                      └── CodexRuntime (próxima execução)
```

### Core

`src/core` contém tipos de domínio, o catálogo de eventos e o `EventBus`. Um evento publicado é validado, persistido pelo repositório configurado e entregue aos assinantes. A projeção de estado traduz esses fatos para um snapshot de UI.

### Infraestrutura

`src/infrastructure/sqlite` expõe a interface de repositório SQLite e o esquema inicial. O processo principal abre `mirante-sabia.db` no diretório de dados da aplicação e é o único processo que pode acessá-lo. A implementação usa SQLite WebAssembly, evitando módulos nativos e mantendo a mesma persistência local. `src/runtimes/codex` contém o adaptador de execução e streaming do Codex CLI; ele usa argumentos de processo, nunca um shell.

### Aplicação Electron

O `main` inicia a janela, registra o Event Bus e os handlers IPC. O `preload` expõe somente `events.list`, `events.publish` e `events.subscribe`; o renderer não recebe acesso direto a processos, filesystem ou banco.

### Projeções de interface

Canvas (React Flow), Activity e Office (PixiJS) recebem `AppState` do Zustand. O renderer reidrata a projeção com o log SQLite e escuta o stream IPC. O botão da demonstração publica eventos por essa mesma ponte.

## Limites explícitos

- Nenhum provider além de Codex CLI é modelado nesta fase.
- A execução real do Codex CLI ainda não está conectada a um controle de UI; o adaptador permanece isolado enquanto a ação de “executar com Codex” é desenhada.
- SQLite é local por projeto; sincronização e multiusuário ficam fora do MVP.
