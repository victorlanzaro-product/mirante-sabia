# Mirante Sabiá

Desktop local para coordenar um squad de agentes de IA. O Maestro planeja, o Dev implementa, o Reviewer revisa e **você** decide o que entra. O escritório pixel é só a projeção: a verdade fica no Event Log.

![Escritório operacional com o posto de comando](outputs/office-12-natural.png)

Um mirante é o lugar alto de onde se vê tudo sem estar no meio de tudo — a posição do operador. O sabiá fica no parapeito olhando. Sem acento, `sabia` é o pretérito de saber: o log guarda o que aconteceu e responde por cada decisão.

## Como rodar (missão real)

O squad só roda no **Electron**. Configure o provider desejado em Configurações e declare um perfil pessoal para o workspace; Codex CLI e Claude Code precisam estar instalados e autenticados.

```bash
npm install
npm run dev
```

1. Complete o Welcome (autonomia: o squad segue sozinho ou pede sua aprovação).
2. Em **Configurações**, confira os providers registrados (Disponível / Não encontrado / Sem login) e declare o perfil pessoal do provider escolhido.
3. Escolha um workspace (pasta absoluta). Sem isso o Maestro não planeja e o Dev não escreve.
4. Crie a primeira missão (**Planejar missão** ou **Nova tarefa**). O bootstrap não cria tarefa de exemplo.
5. Se a autonomia for “pedir aprovação”, clique **Executar Dev**.
6. O Reviewer corre sozinho. O gate humano aparece no posto de comando.

A UI só pede. O processo principal persiste o Event Bus em SQLite, escolhe o provider configurado por agente no próximo dispatch e aplica o plano. Execuções antigas preservam o provider registrado no início.

![Primeira jornada no Welcome](outputs/welcome-natural.png)

## Demo e uso

O preview abaixo é a forma mais rápida de conhecer as telas sem autenticar
providers. `?demo=6` e `?demo=12` exibem estados fictícios; não executam CLIs,
não selecionam workspace e não gravam missões. A imagem acima mostra o escritório
pixel; a imagem do Welcome registra a primeira etapa da jornada.

## Preview no navegador

```bash
npm run dev:web
```

`npm run dev:web` e `?demo=6` / `?demo=12` mostram demonstrações fictícias com runtimes mistos. **Não disparam CLI**, não escolhem workspace e não persistem missão.

## O que o operador vê

| Tela | Função |
| --- | --- |
| Escritório | Projeção PixiJS do Event Log: Maestro, Dev, Reviewer e você |
| Posto de comando | Próxima ação concreta (Codex, workspace, missão, Executar Dev, gate) |
| Canvas | Topologia e conexões que autorizam o fluxo |
| Atividade | Trilha de eventos persistidos |
| Configurações | Workspace, providers registrados e disponibilidade, perfis pessoais por provider, governança e auditoria exportável |

No escritório, **Precisa de você** conta agentes únicos pela projeção replayável do Event Log e abre a fila da espera mais antiga. Cada mesa mostra um estado legível e o tempo desde a atividade; execução sem atividade ou mensagem por mais de dois minutos aparece como “sem sinal do provider”. O Squad agora também anuncia e descreve a atenção pendente. `?demo=12` é uma fixture fictícia abrangendo os motivos de atenção; demos não disparam CLI.

## Arquitetura (resumo)

```text
Renderer (pede)  →  Main (decide)  →  Codex CLI
                 ←  Event Log SQLite
Pixel Office = projeção. Não é fonte de verdade.
```

Runtimes registrados nesta fatia: **Codex CLI** e **Claude Code**. O operador escolhe provider e modelo por agente no Inspector. Cada execução exige perfil pessoal declarado para aquele provider; indisponibilidade ou falta de login bloqueia a execução sem troca silenciosa. A presença do CLI não prova que a conta seja pessoal. Segredos não entram no `RunSpec` nem no Event Log; evidências passam por redação.

## Documentação

- [SPEC.md](SPEC.md) — jornada e entidades
- [ARCHITECTURE.md](ARCHITECTURE.md) — camadas e invariantes
- [EVENTS.md](EVENTS.md) — catálogo do Event Bus

## Licença

O código e a documentação deste repositório usam a licença MIT, disponível em
[LICENSE](LICENSE).
