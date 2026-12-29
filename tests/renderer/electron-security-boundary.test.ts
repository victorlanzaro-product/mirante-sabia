import { readFileSync, readdirSync } from 'node:fs'
import { resolve } from 'node:path'
import ts from 'typescript'
import { describe, expect, it } from 'vitest'

function property(object: ts.ObjectLiteralExpression, name: string): ts.PropertyAssignment | undefined {
  return object.properties.find((entry): entry is ts.PropertyAssignment =>
    ts.isPropertyAssignment(entry) &&
    ((ts.isIdentifier(entry.name) && entry.name.text === name) ||
      (ts.isStringLiteral(entry.name) && entry.name.text === name))
  )
}

function rendererSources(directory: string): string[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const path = resolve(directory, entry.name)
    if (entry.isDirectory()) return rendererSources(path)
    return entry.isFile() && /\.tsx?$/.test(entry.name) ? [path] : []
  })
}

describe('Electron renderer security boundary', () => {
  it('keeps contextIsolation enabled and nodeIntegration disabled in webPreferences', () => {
    const mainPath = resolve(process.cwd(), 'src/main/index.ts')
    const mainSource = readFileSync(mainPath, 'utf8')
    const mainFile = ts.createSourceFile(mainPath, mainSource, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS)
    let webPreferences: ts.ObjectLiteralExpression | undefined

    const visit = (node: ts.Node): void => {
      if (ts.isNewExpression(node) && ts.isIdentifier(node.expression) && node.expression.text === 'BrowserWindow') {
        const options = node.arguments?.[0]
        if (options && ts.isObjectLiteralExpression(options)) {
          const preferences = property(options, 'webPreferences')?.initializer
          if (preferences && ts.isObjectLiteralExpression(preferences)) webPreferences = preferences
        }
      }
      ts.forEachChild(node, visit)
    }
    visit(mainFile)

    expect(webPreferences, 'BrowserWindow webPreferences').toBeDefined()
    const contextIsolation = property(webPreferences!, 'contextIsolation')?.initializer
    const nodeIntegration = property(webPreferences!, 'nodeIntegration')?.initializer
    const sandbox = property(webPreferences!, 'sandbox')?.initializer
    expect(contextIsolation?.kind).toBe(ts.SyntaxKind.TrueKeyword)
    expect(nodeIntegration?.kind).toBe(ts.SyntaxKind.FalseKeyword)
    expect(sandbox?.kind).toBe(ts.SyntaxKind.TrueKeyword)
  })

  it('bloqueia janelas novas, webviews, navegações externas, permissões e define CSP', () => {
    const main = readFileSync('src/main/index.ts', 'utf8')
    expect(main).toContain("setWindowOpenHandler(() => ({ action: 'deny' }))")
    expect(main).toContain("on('will-attach-webview'")
    expect(main).toContain("on('will-navigate'")
    expect(main).toContain('setPermissionRequestHandler')

    for (const htmlPath of ['src/renderer/index.html', 'index.html']) {
      const html = readFileSync(htmlPath, 'utf8')
      expect(html, htmlPath).toContain('http-equiv="Content-Security-Policy"')
      expect(html, htmlPath).toContain("script-src 'self'")
      expect(html, htmlPath).toContain("object-src 'none'")
    }
  })

  it('does not let renderer source access require or process', () => {
    const root = resolve(process.cwd(), 'src/renderer')
    const usages: string[] = []

    for (const path of rendererSources(root)) {
      const source = readFileSync(path, 'utf8')
      const file = ts.createSourceFile(path, source, ts.ScriptTarget.Latest, true, path.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS)
      const visit = (node: ts.Node): void => {
        if (ts.isIdentifier(node) && (node.text === 'require' || node.text === 'process')) {
          usages.push(`${path}:${file.getLineAndCharacterOfPosition(node.getStart(file)).line + 1} ${node.text}`)
        }
        ts.forEachChild(node, visit)
      }
      visit(file)
    }

    expect(usages).toEqual([])
  })
})

it('abre apenas o endereço HTTPS do PR registrado pelo Main',()=>{
  const main=readFileSync('src/main/index.ts','utf8')
  const preload=readFileSync('src/preload/index.ts','utf8')
  expect(preload).toContain("ipcRenderer.invoke('mirante:shell:open-pull-request', { executionId })")
  expect(main).toContain('shell.openExternal')
  expect(main).toContain("protocol !== 'https:'")
  expect(main).toContain('pullRequest?.url')
})
