# Sprites do Mirante

- `sprites.json`: manifesto (paleta, poses, animais, tileset). Validado por `sprites-manifest.ts`.
- `../../assets/sprites/*.png`: folhas de sprites. Hoje são **provisórias** (`"provisional": true`).
- `../../../../scripts/gerar-sprites-provisorios.mjs`: gerador determinístico dos provisórios.

## Formato

Uma folha por animal: colunas = quadros (2), linhas = poses na ordem
`working, waiting, reviewing, blocked, idle`. Célula 32x32 (Maestro 32x48).
`avatarCrop {x,y,w,h}` recorta o avatar da própria folha. Tileset: 8 tiles de 16x16 em uma linha.
Só PNG RGBA 8 bits; pixels opacos devem usar cores de `paleta.base` ou `paleta.tons`; o resto, alfa 0.

## Regenerar os provisórios

```
node scripts/gerar-sprites-provisorios.mjs --manifesto
```

Sem `--manifesto`, só os PNG são reescritos. `--saida <pasta>` muda o destino dos PNG.

## Trocar pela arte final

1. Substitua o PNG em `src/renderer/assets/sprites/` mantendo nome, dimensões e layout de linhas/colunas.
2. No `sprites.json`, ajuste `avatarCrop` se necessário, declare no `paleta.tons` as cores novas e mude
   `provisional` para `false` daquele sprite.
3. Depois disso, não rode o gerador sem `--saida`: ele sobrescreve os PNG finais (e o manifesto, com `--manifesto`).
   O teste "reproduz os PNG versionados" deve ser removido ou restrito aos sprites que ainda são provisórios.
4. `npm test` (`tests/renderer/sprites.test.ts`) confere dimensões, poses, recortes e paleta.
