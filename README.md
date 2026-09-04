# Mirante Sabiá

Orquestrador local de squads de agentes de IA, apresentado como um estúdio pixel-art.

Um mirante é o lugar alto de onde se vê tudo sem estar no meio de tudo — que é
exatamente a posição do operador aqui: o squad trabalha embaixo, você observa de
cima e decide o que passa. O sabiá é quem fica no parapeito olhando. E sem acento,
`sabia` é o pretérito de saber: o event log guarda tudo o que aconteceu, com
evidência, e sabe responder por cada decisão.

![Pixel Office](outputs/office-12-wide.png)

## Primeira vertical slice

Uma missão percorre Maestro → Dev → Reviewer → aprovação humana. O operador pode
deixar o Maestro escolher o developer pela delegação configurada no Canvas,
compartilhar Context Packs dirigidos e acompanhar o mesmo stream de eventos no
Canvas, Activity, Operations e Pixel Office.

## Começar

Missão real (Electron):

```bash
npm install
npm run dev
```

1. Complete o Welcome (autonomia).
2. Confira **Configurações → Codex CLI** (precisa estar no PATH e autenticado).
3. Escolha um workspace (pasta absoluta).
4. Crie uma missão (**Planejar missão** ou **Nova tarefa**). O bootstrap não cria tarefa de exemplo.
5. Se a autonomia for “pedir aprovação”, clique **Executar Dev**.
6. O Reviewer corre sozinho; o gate humano aparece no posto de comando.

O Event Bus fica em SQLite no processo principal. A UI só pede; o Main executa Codex.

Preview visual no navegador (`npm run dev:web`, `?demo=6`) **não dispara Codex**. Serve para o escritório, não para o squad.

Leia [SPEC.md](SPEC.md), [ARCHITECTURE.md](ARCHITECTURE.md) e [EVENTS.md](EVENTS.md).
