> **Atualização (dez/2026):** este plano ficou histórico. O Mirante virou um sabiá-laranjeira e todo o
> elenco (Mirante + 11 animais) passou a ser desenhado em código por
> `node ferramentas/sprites/gerar-sprites.mjs`, com a paleta da logo (`src/brand/sabia.svg`). Os scripts
> Python abaixo não devem mais ser usados para os personagens: sobrescreveriam os sprites gerados.

# Plano e Prompt — Completar os 5 Bichinhos Restantes (Pixel Art Cerrado)

## Status atual em produção (`src/renderer/assets/cerrado/`)
- **Cenário (`1448×876` indexado, 37.7 KB):** atualizado com o novo escritório em pixel art 31 cores.
- **Mesas (`mesa-0..5.png`, `102×48` indexado, ~1.3 KB cada):** atualizadas com mesa, computador no lado interno e adornos variados.
- **Bichinhos atualizados (7/12):** `maestro` (+ `maestro-corpo` e `maestro-andando`), `capivara`, `arara-azul`, `onca-pintada`, `tucano`, `tamandua`, `lontra`.
- **Pendentes (5/12, aguardando reset da cota de imagem):**
  1. `tatu-bola` (Tatu-bola)
  2. `coruja` (Coruja-buraqueira)
  3. `mico-leao-dourado` (Mico-leão-dourado)
  4. `papagaio` (Papagaio-verdadeiro)
  5. `jabuti` (Jabuti-piranga)

---

## Prompt pronto para colar depois do reset da cota

> Copie e cole o bloco abaixo em uma nova mensagem assim que a cota do gerador de imagens resetar:

```text
A cota de geração de imagens resetou! Vamos completar os 5 bichinhos restantes do Cerrado
(tatu-bola, coruja, mico-leao-dourado, papagaio e jabuti) seguindo exatamente o mesmo padrão
pixel art dos outros 7 já integrados:

1. Gere cada um dos 5 bichinhos separadamente (1:1, 16-bit SNES/Stardew pixel art, contorno
   escuro 1px #1e1624, vista 3/4 frontal-direita, sentado da cintura para cima, sem mesa, sem
   cadeira, sem sombra, sem roupa, sem texto, centralizado com ~12% de margem em fundo sólido
   magenta puro #FF00FF):
   - char-tatu-bola: Tatu-bola (Three-banded Armadillo) — carapaça articulada terracota/areia,
     focinho pontudo simpático, orelhinhas altas, olhos escuros brilhantes.
   - char-coruja: Coruja-buraqueira (Burrowing Owl) — plumagem marrom-terrosa salpicada de creme,
     sobrancelhas brancas expressivas, olhos grandes âmbar-dourados, biquinho curvo amarelo.
   - char-mico-leao-dourado: Mico-leão-dourado (Golden Lion Tamarin) — juba fofa dourado-alaranjada
     emoldurando rostinho escuro simpático, olhos curiosos brilhantes.
   - char-papagaio: Papagaio-verdadeiro (Turquoise-fronted Amazon Parrot) — plumagem verde-folha
     vibrante, bochecha/testa amarelo-sol, detalhe vermelho/azul na asa, bico curvo escuro.
   - char-jabuti: Jabuti-piranga (Red-footed Tortoise) — casco abobadado marrom-escuro com centros
     hexagonais ocre-dourados, cabeça e pescoço verde-oliva com leve detalhe coral, sorriso calmo.

2. Salve os raw gerados em outputs/prototipo-gemini/raw/ como:
   - char-tatu-bola.jpg
   - char-coruja.jpg
   - char-mico-leao-dourado.jpg
   - char-papagaio.jpg
   - char-jabuti.jpg

3. Atualize a lista de animais em scripts/pixelart-crisp.py para incluir os 5 novos e rode:
   python3 scripts/pixelart-crisp.py && python3 scripts/integrar-arte-cerrado.py

4. Rode as verificações (npm run typecheck, npx vitest run tests/renderer/cerrado*, git diff --check)
   e atualize outputs/prototipo-gemini/crisp/catalogo-carinhas.png para conferirmos os 12 juntos.
```
