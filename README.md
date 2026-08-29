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

```bash
npm install
npm run dev
```

O Event Bus é persistido em SQLite pelo processo principal do Electron. A UI usa
uma ponte IPC tipada; o runtime Codex CLI é executado pelo Main, com sandbox,
evidências, revisão independente e gate humano. Selecione um workspace e crie uma
missão em `Nova missão` para iniciar um fluxo real.

Leia [SPEC.md](SPEC.md), [ARCHITECTURE.md](ARCHITECTURE.md) e [EVENTS.md](EVENTS.md).
