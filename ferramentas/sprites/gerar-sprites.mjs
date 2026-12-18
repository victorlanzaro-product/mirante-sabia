#!/usr/bin/env node
// Gera os sprites do Escritório (Mirante sabiá + animais do squad) em PNG indexado 64×64.
// Uso: node ferramentas/sprites/gerar-sprites.mjs [pasta-de-saída] [--so nome,nome]
// Determinístico e sem dependências: rodar de novo produz os mesmos bytes.
import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { ANIMAIS, renderAnimal, renderMirante, renderPoleiro } from './elenco.mjs'
import { encodePng } from './pixel.mjs'

const args = process.argv.slice(2)
const soIndex = args.indexOf('--so')
const so = soIndex >= 0 ? new Set(args[soIndex + 1].split(',')) : null
const positional = args.filter((arg, i) => !arg.startsWith('--') && (soIndex < 0 || i !== soIndex + 1))
const out = resolve(positional[0] ?? join(dirname(fileURLToPath(import.meta.url)), '../../src/renderer/assets/cerrado'))
mkdirSync(out, { recursive: true })

const written = []
const save = (name, layer) => { writeFileSync(join(out, `${name}.png`), encodePng(layer)); written.push(name) }
const fileFor = (animal, pose) => (pose === 'trabalhando' ? animal : `${animal}-${pose}`)

if (!so || so.has('mirante')) {
  const { poses, voando } = renderMirante()
  for (const [pose, layer] of Object.entries(poses)) save(fileFor('mirante', pose), layer)
  save('mirante-voando', voando)
  save('poleiro-ipe', renderPoleiro())
}
for (const animal of Object.keys(ANIMAIS)) {
  if (so && !so.has(animal)) continue
  for (const [pose, layer] of Object.entries(renderAnimal(animal))) save(fileFor(animal, pose), layer)
}
console.log(`${written.length} sprites em ${out}`)
