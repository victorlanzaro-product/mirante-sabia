import { readFileSync, readdirSync } from 'node:fs'
import { resolve } from 'node:path'
import ts from 'typescript'
import { describe, expect, it } from 'vitest'

const rendererRoot = resolve(process.cwd(), 'src/renderer')
function sources(directory: string): string[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const path = resolve(directory, entry.name)
    if (entry.isDirectory()) return sources(path)
    return /\.tsx?$/.test(entry.name) ? [path] : []
  })
}

/** Todas as cadeias `window.mirante.<grupo>.<método>` usadas no renderer. */
function bridgeCalls(): string[] {
  const calls: string[] = []
  for (const path of sources(rendererRoot)) {
    const file = ts.createSourceFile(path, readFileSync(path, 'utf8'), ts.ScriptTarget.Latest, true, path.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS)
    const visit = (node: ts.Node) => {
      if (ts.isPropertyAccessExpression(node) && ts.isPropertyAccessExpression(node.expression)) {
        const text = node.getText().replace(/!/g, '').replace(/\?\./g, '.')
        const match = /^window\.mirante\.(\w+)\.(\w+)$/.exec(text)
        if (match) calls.push(`${match[1]}.${match[2]}`)
      }
      ts.forEachChild(node, visit)
    }
    visit(file)
  }
  return [...new Set(calls)].sort()
}

describe('o renderer só envia comandos, nunca publica evento (borda A1a)', () => {
  it('a ponte expõe do Event Log só leitura: list e subscribe', () => {
    const preload = readFileSync(resolve(process.cwd(), 'src/preload/index.ts'), 'utf8')
    const eventsBlock = /events: \{([\s\S]*?)\n  \},\n  commands/.exec(preload)?.[1] ?? ''
    expect([...eventsBlock.matchAll(/^\s{4}(\w+):/gm)].map((match) => match[1])).toEqual(['list', 'subscribe'])
  })

  it('nenhum código do renderer chama algo de events além de list/subscribe', () => {
    const eventCalls = bridgeCalls().filter((call) => call.startsWith('events.'))
    expect(eventCalls).toEqual(['events.list', 'events.subscribe'])
  })

  it('tudo o que o renderer pede ao Main passa por uma área autorizada da ponte', () => {
    const groups = new Set(bridgeCalls().map((call) => call.split('.')[0]))
    expect([...groups].sort()).toEqual(['chat', 'codex', 'commands', 'events', 'feedback', 'privacy', 'projects', 'terminal', 'tools', 'workspace'])
    // A conversa só envia, refaz, para e acompanha; nunca grava evento por conta própria.
    expect(bridgeCalls().filter(call => call.startsWith('chat.'))).toEqual(['chat.current', 'chat.onEvent', 'chat.retry', 'chat.send', 'chat.stop'])
    expect(bridgeCalls().filter(call => /^(feedback|privacy)\./.test(call))).toEqual(['feedback.open', 'feedback.prepare', 'privacy.deleteHistory', 'privacy.oldCopies', 'privacy.openDataFolder', 'privacy.openRules'])
    expect(bridgeCalls().filter(call => call.startsWith('projects.'))).toEqual(['projects.choose', 'projects.inspect', 'projects.list', 'projects.resume'])
    expect(bridgeCalls().filter(call => call.startsWith('tools.'))).toEqual(['tools.detect', 'tools.recheck'])
  })

  it('o renderer não importa o barramento, o repositório nem ipcRenderer', () => {
    const offenders = sources(rendererRoot).filter((path) => /from ['"][^'"]*(core\/event-bus|infrastructure\/|main\/|electron['"])/.test(readFileSync(path, 'utf8')))
    expect(offenders).toEqual([])
  })

  it('o modelo da ADE não toca na ponte: só emite callbacks', () => {
    expect(readFileSync(resolve(rendererRoot, 'src', 'ade-model.ts'), 'utf8')).not.toMatch(/window\.mirante|ipcRenderer/)
  })
})
