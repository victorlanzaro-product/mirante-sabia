import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, it } from 'vitest'

it('toda tela que escolhe a pasta do projeto remonta depois da troca', () => {
  const dir = join(process.cwd(), 'src/renderer/src')
  const files = readdirSync(dir).filter((name) => name.endsWith('.tsx')).map((name) => ({ name, text: readFileSync(join(dir, name), 'utf8') }))
  const calls = files.flatMap(({ name, text }) => [...text.matchAll(/(?:projects|api!)\.choose\(\)/g)].map((match) => ({ name, index: match.index, text })))
  expect(calls.length).toBeGreaterThanOrEqual(3)
  for (const { name, text, index } of calls) {
    // Na faixa, quem remonta é o `run` que recebe a ação.
    const ok = /window\.location\.reload\(\)/.test(text.slice(index, index + 400)) || (name === 'ProjectStrip.tsx' && /if \(await work\(\)\) \{ window\.location\.reload\(\)/.test(text))
    expect(ok, name).toBe(true)
  }
})

it('pedir ajustes recomeça a tarefa sem exigir outro clique', () => {
  const app = readFileSync('src/renderer/src/App.tsx', 'utf8')
  const body = app.slice(app.indexOf('const requestChanges'), app.indexOf('const integrateNow'))
  expect(body.indexOf('decideApproval(')).toBeGreaterThan(0)
  expect(body.indexOf('startAssignedTask(target)')).toBeGreaterThan(body.indexOf('decideApproval('))
})
